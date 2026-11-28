import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  validateCalibration,
  validateFileEntry,
  validateRecord,
  type Schema,
} from "../scripts/validateCalibration";

const schema = JSON.parse(readFileSync("calibration/schema.json", "utf8")) as Schema;

function record(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "fixture",
    type: "mass_inertia",
    airframeId: "hex-a",
    collectedAt: "2026-11-28T00:00:00Z",
    units: "SI",
    frames: "ENU/FLU",
    mass: 1.2,
    com: [0, 0, 0],
    inertia: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    method: "bifilar pendulum",
    license: "CC-BY-4.0",
    gaps: [],
    ...overrides,
  };
}

function withoutField(field: string): Record<string, unknown> {
  const copy = record();
  delete copy[field];
  return copy;
}

let root: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "windbench-cal-"));
  mkdirSync(join(root, "calibration", "airframes", "hex-a"), { recursive: true });
  writeFileSync(join(root, "calibration", "schema.json"), JSON.stringify(schema));
  writeFileSync(
    join(root, "calibration", "manifest.json"),
    JSON.stringify({ schema: 1, entries: [] }),
  );
  writeFileSync(
    join(root, "calibration", "airframes", "hex-a", "metadata.json"),
    JSON.stringify(record()),
  );
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("calibration schema", () => {
  it("accepts a valid record", () => {
    expect(validateRecord(record(), schema, "fixture")).toEqual([]);
  });

  it("rejects a missing required field", () => {
    expect(validateRecord(withoutField("mass"), schema, "fixture")[0]).toContain(
      "missing required field 'mass'",
    );
  });

  it("rejects an unknown type", () => {
    expect(validateRecord(record({ type: "wind_tunnel" }), schema, "fixture")[0]).toContain(
      "unknown record type",
    );
  });

  it("rejects unknown schema version", () => {
    writeFileSync(
      join(root, "calibration", "schema.json"),
      JSON.stringify({ ...schema, version: 2 }),
    );
    expect(validateCalibration(root).errors[0]).toContain("unsupported schema version");
    writeFileSync(join(root, "calibration", "schema.json"), JSON.stringify(schema));
  });

  it("rejects a malformed sha256", () => {
    const result = validateFileEntry(
      { path: "external://x/y.csv", sha256: "abc", bytes: 10 },
      schema,
      "entry",
      root,
      false,
    );
    expect(result.errors[0]).toContain("invalid sha256");
  });

  it("rejects path traversal", () => {
    const result = validateFileEntry(
      { path: "../secret.csv", sha256: "0".repeat(64), bytes: 10 },
      schema,
      "entry",
      root,
      false,
    );
    expect(result.errors.some((error) => error.includes("unsafe file path"))).toBe(true);
  });

  it("rejects NaN in a numeric field", () => {
    expect(validateRecord(record({ mass: Number.NaN }), schema, "fixture")[0]).toContain(
      "invalid positive",
    );
  });

  it("rejects Infinity in a numeric field", () => {
    expect(validateRecord(record({ mass: Number.POSITIVE_INFINITY }), schema, "fixture")[0]).toContain(
      "invalid positive",
    );
  });

  it("rejects non-SI units", () => {
    expect(validateRecord(record({ units: "imperial" }), schema, "fixture")[0]).toContain(
      "units must be 'SI'",
    );
  });

  it("rejects an unknown frame convention", () => {
    expect(validateRecord(record({ frames: "NED" }), schema, "fixture")[0]).toContain(
      "unknown frame",
    );
  });

  it("rejects a null value without a gaps entry", () => {
    expect(validateRecord(record({ mass: null, gaps: [] }), schema, "fixture")[0]).toContain(
      "not listed in gaps",
    );
  });

  it("accepts a null value with a gaps entry", () => {
    expect(
      validateRecord(record({ mass: null, gaps: ["mass"] }), schema, "fixture").filter((error) =>
        error.includes("'mass'"),
      ),
    ).toEqual([]);
  });

  it("rejects a non-ISO date", () => {
    expect(validateRecord(record({ collectedAt: "yesterday" }), schema, "fixture")[0]).toContain(
      "invalid iso8601",
    );
  });

  it("validates the whole tree and reports coverage", () => {
    const report = validateCalibration(root);
    expect(report.errors).toEqual([]);
    expect(report.coverage.mass_inertia).toBe(1);
  });
});
