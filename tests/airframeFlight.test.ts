import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { defaultControllerParams } from "../src/core/control/controller";
import { configFromAirframeJson } from "../src/core/multirotor/airframe";
import { runMission } from "../src/core/simulation/stepMission";

describe("airframe example missions", () => {
  for (const name of ["quad", "octo"] as const) {
    it(`flies a 5 m step with default controller parameters (${name})`, () => {
      const config = configFromAirframeJson(readFileSync(`examples/${name}.json`, "utf8"));
      const result = runMission(config, defaultControllerParams(config));
      const step = result.phases.find((phase) => phase.name === "step5m");
      const last = result.rows[result.rows.length - 1]!;
      expect(step).toBeDefined();
      expect(step!.overshoot).toBeLessThan(0.3);
      expect(step!.settlingTime).toBeLessThan(25);
      // A 5 m step cannot settle in milliseconds; the time is in seconds.
      expect(step!.settlingTime).toBeGreaterThan(1);
      expect(step!.finalError).toBeLessThan(0.15);
      expect(last.position[0]).toBeGreaterThan(4.8);
      expect(Math.abs(last.position[2] - 5)).toBeLessThan(0.2);
    }, 60_000);
  }
});
