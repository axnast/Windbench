import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  configFromAirframeJson,
  parseAirframeSpec,
} from "../src/core/multirotor/airframe";
import { ringInertia } from "../src/core/multirotor/config";

function example(name: string): string {
  return readFileSync(`examples/${name}.json`, "utf8");
}

function mutate(name: string, patch: Record<string, unknown>): string {
  const parsed = JSON.parse(example(name)) as Record<string, unknown>;
  return JSON.stringify({ ...parsed, ...patch });
}

describe("airframe JSON spec", () => {
  it("accepts a UTF-8 BOM", () => {
    expect(parseAirframeSpec(`\uFEFF${example("quad")}`).name).toBe("example-quad");
  });

  it("loads the three examples with the expected rotor count and ring inertia", () => {
    for (const [name, count] of [["quad", 4], ["hex", 6], ["octo", 8]] as const) {
      const spec = parseAirframeSpec(example(name));
      const config = configFromAirframeJson(example(name));
      expect(spec.rotorCount).toBe(count);
      expect(config.motors).toHaveLength(count);
      expect(config.inertia).toEqual(ringInertia(spec.mass, spec.armLength));
      expect(config.drag.linear).toHaveLength(3);
      expect(config.drag.quadratic).toHaveLength(3);
    }
  });

  it("honours an explicit inertia tensor and drag", () => {
    const inertia = [0.1, 0, 0, 0, 0.1, 0, 0, 0, 0.2];
    const spec = parseAirframeSpec(
      mutate("quad", {
        inertia,
        drag: { linear: [0.1, 0.2, 0.3], quadratic: [0.01, 0.02, 0.03] },
      }),
    );
    const config = configFromAirframeJson(JSON.stringify(spec));
    expect(config.inertia).toEqual(inertia);
    expect(config.drag.linear).toEqual([0.1, 0.2, 0.3]);
    expect(config.drag.quadratic).toEqual([0.01, 0.02, 0.03]);
  });

  it("rejects invalid rotor counts, missing fields and unknown keys", () => {
    expect(() => parseAirframeSpec(mutate("quad", { rotorCount: 5 }))).toThrow(
      /rotorCount must be 4, 6 or 8/,
    );
    expect(() => parseAirframeSpec(mutate("quad", { mass: undefined }))).toThrow(
      /mass must be a finite number/,
    );
    expect(() => parseAirframeSpec(mutate("quad", { nonsense: 1 }))).toThrow(
      /unknown field\(s\): nonsense/,
    );
  });

  it("rejects non-finite, non-positive and structurally bad values", () => {
    expect(() => parseAirframeSpec(mutate("quad", { kT: -1 }))).toThrow(/airframe:/);
    expect(() => parseAirframeSpec(mutate("quad", { maxOmega: "fast" }))).toThrow(
      /maxOmega must be a finite number/,
    );
    expect(() => parseAirframeSpec(mutate("quad", { inertia: [1, 2, 3] }))).toThrow(
      /inertia must be an array of 9/,
    );
    expect(() => parseAirframeSpec(mutate("quad", { drag: { linear: [-1, 0, 0] } }))).toThrow(
      /airframe: drag\.linear components must be non-negative/,
    );
    expect(() => parseAirframeSpec(mutate("quad", { version: 2 }))).toThrow(/version must be 1/);
    expect(() => parseAirframeSpec("{ not json")).toThrow(/invalid JSON/);
  });

  it("reuses validateConfig for a singular inertia tensor", () => {
    expect(() =>
      parseAirframeSpec(mutate("quad", { inertia: [0, 0, 0, 0, 0, 0, 0, 0, 0] })),
    ).toThrow(/airframe:/);
  });
});
