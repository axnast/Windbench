/**
 * Pure, DOM-free JSON airframe spec -> MultirotorConfig loader.
 *
 * The spec is deliberately small: geometry and motor constants only. It is
 * converted with the existing quad/hex/octo factories (which apply the thin-
 * ring inertia default when no tensor is given) and then checked with the
 * same `validateConfig` used by every other config. All errors carry the
 * offending field name so CLI users get an actionable message.
 */

import type { Mat3 } from "../math/mat3";
import type { Vec3 } from "../math/vec3";
import {
  makeHex,
  makeOcto,
  makeQuad,
  validateConfig,
  type MultirotorConfig,
  type MultirotorOptions,
} from "./config";

export interface AirframeSpec {
  readonly version: 1;
  readonly name: string;
  readonly mass: number;
  readonly armLength: number;
  readonly rotorCount: 4 | 6 | 8;
  readonly kT: number;
  readonly kQ: number;
  readonly maxOmega: number;
  readonly minOmega?: number;
  readonly motorTimeConstant: number;
  readonly inertia?: readonly number[];
  readonly drag?: {
    readonly linear?: readonly number[];
    readonly quadratic?: readonly number[];
  };
  readonly groundPlane?: boolean;
}

const TOP_LEVEL_KEYS = [
  "version", "name", "mass", "armLength", "rotorCount", "kT", "kQ",
  "maxOmega", "minOmega", "motorTimeConstant", "inertia", "drag", "groundPlane",
] as const;

const DRAG_KEYS = ["linear", "quadratic"] as const;

function asObject(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError(`${path} must be a JSON object`);
  }
  return value as Record<string, unknown>;
}

function assertKeys(
  object: Record<string, unknown>,
  allowed: readonly string[],
  path: string,
): void {
  const unknown = Object.keys(object)
    .filter((key) => !allowed.includes(key))
    .sort();
  if (unknown.length > 0) {
    throw new TypeError(`${path}: unknown field(s): ${unknown.join(", ")}`);
  }
}

function requiredNumber(
  object: Record<string, unknown>,
  key: string,
  path: string,
): number {
  const value = object[key];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`${path}.${key} must be a finite number`);
  }
  return value;
}

function optionalNumber(
  object: Record<string, unknown>,
  key: string,
  path: string,
): number | undefined {
  return object[key] === undefined ? undefined : requiredNumber(object, key, path);
}

function triple(value: unknown, path: string): Vec3 {
  if (!Array.isArray(value) || value.length !== 3) {
    throw new TypeError(`${path} must be an array of 3 numbers`);
  }
  value.forEach((component, index) => {
    if (typeof component !== "number" || !Number.isFinite(component)) {
      throw new TypeError(`${path}[${index}] must be a finite number`);
    }
  });
  return [value[0] as number, value[1] as number, value[2] as number];
}

/** Parse and validate the JSON text of an airframe spec. */
export function parseAirframeSpec(json: string): AirframeSpec {
  let raw: unknown;
  try {
    // Windows editors often prepend a UTF-8 BOM, which JSON.parse rejects.
    const text = json.charCodeAt(0) === 0xfeff ? json.slice(1) : json;
    raw = JSON.parse(text);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new SyntaxError(`airframe: invalid JSON: ${detail}`);
  }
  const object = asObject(raw, "airframe");
  assertKeys(object, TOP_LEVEL_KEYS, "airframe");

  if (object.version !== 1) {
    throw new TypeError("airframe.version must be 1");
  }
  if (typeof object.name !== "string" || object.name.trim() === "") {
    throw new TypeError("airframe.name must be a non-empty string");
  }
  const rotorCount = object.rotorCount;
  if (rotorCount !== 4 && rotorCount !== 6 && rotorCount !== 8) {
    throw new TypeError("airframe.rotorCount must be 4, 6 or 8");
  }
  if (typeof object.groundPlane !== "undefined" && typeof object.groundPlane !== "boolean") {
    throw new TypeError("airframe.groundPlane must be a boolean");
  }

  let inertia: readonly number[] | undefined;
  if (object.inertia !== undefined) {
    if (!Array.isArray(object.inertia) || object.inertia.length !== 9) {
      throw new TypeError("airframe.inertia must be an array of 9 row-major numbers");
    }
    object.inertia.forEach((value, index) => {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new TypeError(`airframe.inertia[${index}] must be a finite number`);
      }
    });
    inertia = object.inertia as readonly number[];
  }

  let drag: AirframeSpec["drag"] | undefined;
  if (object.drag !== undefined) {
    const dragObject = asObject(object.drag, "airframe.drag");
    assertKeys(dragObject, DRAG_KEYS, "airframe.drag");
    const linear = dragObject.linear === undefined ? undefined : triple(dragObject.linear, "airframe.drag.linear");
    const quadratic = dragObject.quadratic === undefined ? undefined : triple(dragObject.quadratic, "airframe.drag.quadratic");
    drag = {
      ...(linear === undefined ? {} : { linear }),
      ...(quadratic === undefined ? {} : { quadratic }),
    };
  }
  const minOmega = optionalNumber(object, "minOmega", "airframe");

  const spec: AirframeSpec = {
    version: 1,
    name: object.name.trim(),
    mass: requiredNumber(object, "mass", "airframe"),
    armLength: requiredNumber(object, "armLength", "airframe"),
    rotorCount,
    kT: requiredNumber(object, "kT", "airframe"),
    kQ: requiredNumber(object, "kQ", "airframe"),
    maxOmega: requiredNumber(object, "maxOmega", "airframe"),
    motorTimeConstant: requiredNumber(object, "motorTimeConstant", "airframe"),
    ...(minOmega === undefined ? {} : { minOmega }),
    ...(inertia === undefined ? {} : { inertia }),
    ...(drag === undefined ? {} : { drag }),
    ...(object.groundPlane === undefined ? {} : { groundPlane: object.groundPlane as boolean }),
  };
  // Range checks shared with every other config (positive mass, kT, ...).
  airframeToConfig(spec);
  return spec;
}

function vec3Of(value: readonly number[] | undefined, path: string): Vec3 | undefined {
  if (value === undefined) return undefined;
  if (value.length !== 3 || value.some((item) => !Number.isFinite(item))) {
    throw new TypeError(`${path} must be 3 finite numbers`);
  }
  return [value[0]!, value[1]!, value[2]!];
}

function mat3Of(value: readonly number[] | undefined): Mat3 | undefined {
  if (value === undefined) return undefined;
  if (value.length !== 9 || value.some((item) => !Number.isFinite(item))) {
    throw new TypeError("airframe.inertia must be 9 finite numbers");
  }
  return value as unknown as Mat3;
}

/** Build a config from a validated spec, reusing the standard factories. */
export function airframeToConfig(spec: AirframeSpec): MultirotorConfig {
  const inertia = mat3Of(spec.inertia);
  const linearDrag = vec3Of(spec.drag?.linear, "airframe.drag.linear");
  const quadraticDrag = vec3Of(spec.drag?.quadratic, "airframe.drag.quadratic");
  const options: MultirotorOptions = {
    mass: spec.mass,
    armLength: spec.armLength,
    kT: spec.kT,
    kQ: spec.kQ,
    maxOmega: spec.maxOmega,
    motorTimeConstant: spec.motorTimeConstant,
    ...(inertia === undefined ? {} : { inertia }),
    ...(linearDrag === undefined ? {} : { linearDrag }),
    ...(quadraticDrag === undefined ? {} : { quadraticDrag }),
    ...(spec.groundPlane === undefined ? {} : { groundPlane: spec.groundPlane }),
    ...(spec.minOmega === undefined ? {} : { minOmega: spec.minOmega }),
  };
  try {
    const config =
      spec.rotorCount === 4
        ? makeQuad(options)
        : spec.rotorCount === 6
          ? makeHex(options)
          : makeOcto(options);
    validateConfig(config);
    return config;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new RangeError(`airframe: ${detail}`);
  }
}

/** Convenience for CLI callers: parse a JSON string and build its config. */
export function configFromAirframeJson(json: string): MultirotorConfig {
  return airframeToConfig(parseAirframeSpec(json));
}
