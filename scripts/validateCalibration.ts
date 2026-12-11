/**
 * Dependency-free calibration record validator.
 *
 * Usage: tsx scripts/validateCalibration.ts [--strict] [root]
 *
 * --strict fails when an external file is missing locally. Default warns.
 * Exit code 1 on structural errors.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

type JsonObject = Record<string, unknown>;

export interface Schema {
  readonly version: number;
  readonly recordTypes: readonly string[];
  readonly units: string;
  readonly frames: readonly string[];
  readonly required: Readonly<Record<string, readonly string[]>>;
  readonly fieldTypes: Readonly<Record<string, string>>;
  readonly fileEntry: {
    readonly required: readonly string[];
    readonly sha256Pattern: string;
  };
}

export interface ValidationReport {
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
  readonly coverage: Readonly<Record<string, number>>;
}

function readJson(path: string): JsonObject {
  const text = readFileSync(path, "utf8");
  // Tolerate a UTF-8 BOM from Windows editors.
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const parsed: unknown = JSON.parse(body);
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${path}: expected a JSON object`);
  }
  return parsed as JsonObject;
}

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): boolean {
  return typeof value === "number" && Number.isFinite(value);
}

function isVec3(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((component) => isFiniteNumber(component))
  );
}

function isMat3(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length === 9 &&
    value.every((component) => isFiniteNumber(component))
  );
}

/** Validate one metadata record against the schema. */
export function validateRecord(
  record: JsonObject,
  schema: Schema,
  label: string,
): readonly string[] {
  const errors: string[] = [];
  const type = record.type;
  if (typeof type !== "string" || !schema.recordTypes.includes(type)) {
    return [`${label}: unknown record type ${String(type)}`];
  }
  for (const field of schema.required[type] ?? []) {
    if (!(field in record) || record[field] === undefined) {
      errors.push(`${label}: missing required field '${field}'`);
    }
  }
  if (record.units !== schema.units) {
    errors.push(`${label}: units must be '${schema.units}'`);
  }
  if (typeof record.frames === "string" && !schema.frames.includes(record.frames)) {
    errors.push(`${label}: unknown frame convention '${record.frames}'`);
  }
  const gaps = Array.isArray(record.gaps)
    ? record.gaps.filter((entry): entry is string => typeof entry === "string")
    : [];
  for (const [field, kind] of Object.entries(schema.fieldTypes)) {
    if (!(field in record) || record[field] === undefined) continue;
    const value = record[field];
    if (value === null) {
      if (!gaps.includes(field)) errors.push(`${label}: '${field}' is null but not listed in gaps`);
      continue;
    }
    const valid =
      kind === "string"
        ? typeof value === "string" && value.length > 0
        : kind === "iso8601"
          ? typeof value === "string" && !Number.isNaN(Date.parse(value))
          : kind === "positive"
            ? isFiniteNumber(value) && (value as number) > 0
            : kind === "nonNegative"
              ? isFiniteNumber(value) && (value as number) >= 0
              : kind === "finite"
                ? isFiniteNumber(value)
                : kind === "unit"
                  ? isFiniteNumber(value) && (value as number) >= 0 && (value as number) <= 1
                  : kind === "vec3"
                    ? isVec3(value)
                    : kind === "mat3"
                      ? isMat3(value)
                      : kind === "stringArray"
                        ? Array.isArray(value) && value.every((entry) => typeof entry === "string")
                        : kind === "fileList"
                          ? Array.isArray(value) && value.every(isObject)
                          : true;
    if (!valid) errors.push(`${label}: invalid ${kind} for '${field}'`);
  }
  return errors;
}

export function validateFileEntry(
  entry: JsonObject,
  schema: Schema,
  label: string,
  root: string,
  strict: boolean,
): { readonly errors: string[]; readonly warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  for (const field of schema.fileEntry.required) {
    if (!(field in entry)) errors.push(`${label}: file entry missing '${field}'`);
  }
  const path = entry.path;
  if (typeof path !== "string" || path.length === 0) {
    errors.push(`${label}: file path must be a non-empty string`);
  } else {
    if (path.includes("..") || isAbsolute(path)) {
      errors.push(`${label}: unsafe file path '${path}'`);
    }
    if (!(path.startsWith("external://") || path.startsWith("calibration/"))) {
      errors.push(`${label}: file path must start with external:// or calibration/`);
    }
    const local = path.startsWith("calibration/") ? join(root, path) : null;
    const hash = entry.sha256;
    if (typeof hash !== "string" || !new RegExp(schema.fileEntry.sha256Pattern).test(hash)) {
      errors.push(`${label}: invalid sha256`);
    }
    if (!Number.isInteger(entry.bytes) || (entry.bytes as number) <= 0) {
      errors.push(`${label}: bytes must be a positive integer`);
    }
    if (local !== null) {
      if (!existsSync(local)) {
        const message = `${label}: local file missing ${relative(root, local)}`;
        if (strict) errors.push(message);
        else warnings.push(message);
      } else {
        const bytes = readFileSync(local);
        const actual = createHash("sha256").update(bytes).digest("hex");
        if (actual !== hash) errors.push(`${label}: sha256 mismatch`);
        if (bytes.length !== entry.bytes) errors.push(`${label}: byte count mismatch`);
      }
    }
  }
  return { errors, warnings };
}

/** Validate a whole calibration tree. */
export function validateCalibration(rootInput: string, strict = false): ValidationReport {
  const root = resolve(rootInput);
  const errors: string[] = [];
  const warnings: string[] = [];
  const schemaPath = join(root, "calibration", "schema.json");
  const manifestPath = join(root, "calibration", "manifest.json");
  if (!existsSync(schemaPath) || !existsSync(manifestPath)) {
    return { errors: ["missing calibration/schema.json or calibration/manifest.json"], warnings, coverage: {} };
  }

  let schema: Schema;
  let manifest: JsonObject;
  try {
    schema = readJson(schemaPath) as unknown as Schema;
    manifest = readJson(manifestPath);
  } catch (error) {
    return { errors: [`unreadable calibration metadata: ${String(error)}`], warnings, coverage: {} };
  }
  if (schema.version !== 1) errors.push(`unsupported schema version ${String(schema.version)}`);
  if (manifest.schema !== schema.version) errors.push("manifest schema does not match schema.json");

  const entries = Array.isArray(manifest.entries) ? manifest.entries : [];
  for (const [index, raw] of entries.entries()) {
    if (!isObject(raw)) {
      errors.push(`manifest entry ${index}: expected an object`);
      continue;
    }
    errors.push(...validateRecord(raw, schema, `manifest entry ${index}`));
    if (Array.isArray(raw.files)) {
      for (const [fileIndex, entry] of raw.files.entries()) {
        if (!isObject(entry)) {
          errors.push(`manifest entry ${index} file ${fileIndex}: expected an object`);
          continue;
        }
        const result = validateFileEntry(
          entry,
          schema,
          `manifest entry ${index} file ${fileIndex}`,
          root,
          strict,
        );
        errors.push(...result.errors);
        warnings.push(...result.warnings);
      }
    }
  }

  const coverage: Record<string, number> = {};
  for (const type of schema.recordTypes) coverage[type] = 0;
  for (const folder of ["airframes", "motors", "props", "flights"]) {
    const dir = join(root, "calibration", folder);
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) {
      const metadataPath = join(dir, name, "metadata.json");
      if (!existsSync(metadataPath)) continue;
      try {
        const record = readJson(metadataPath);
        errors.push(...validateRecord(record, schema, relative(root, metadataPath)));
        if (typeof record.type === "string" && record.type in coverage) {
          coverage[record.type] = (coverage[record.type] ?? 0) + 1;
        }
      } catch (error) {
        errors.push(`${relative(root, metadataPath)}: ${String(error)}`);
      }
    }
  }

  return { errors, warnings, coverage };
}

export function main(argv: readonly string[]): number {
  const strict = argv.includes("--strict");
  const rootArg = argv.find((arg) => !arg.startsWith("--"));
  const report = validateCalibration(rootArg ?? ".", strict);
  for (const warning of report.warnings) console.log(`WARN  ${warning}`);
  for (const error of report.errors) console.error(`ERROR ${error}`);
  console.log("coverage:");
  for (const [type, count] of Object.entries(report.coverage)) {
    console.log(`  ${type}: ${count}`);
  }
  if (report.errors.length > 0) return 1;
  console.log("calibration metadata OK");
  return 0;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
