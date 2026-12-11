import { describe, expect, it } from "vitest";

import { createDisturbanceState, isDisturbanceActive } from "../src/core/disturbance/step";
import { DEFAULT_RAW_SENSOR_PARAMS } from "../src/core/sensing/types";
import { SCENARIO_IDS } from "../src/core/disturbance/scenario";
import {
  TURBULENCE_SCENARIO_IDS,
  TURBULENCE_SCENARIOS,
  turbulenceParamsFor,
} from "../src/core/disturbance/turbulenceScenarios";
import {
  BENCHMARK_SCENARIOS,
  HEADLINE_SCENARIOS,
} from "../src/core/tuning/protocol";

describe("turbulence scenario presets", () => {
  it("pins the four ids and keeps them out of the M6 lists", () => {
    expect([...TURBULENCE_SCENARIO_IDS]).toEqual([
      "turb-light", "turb-moderate", "turb-gusty", "turb-strong",
    ]);
    for (const id of TURBULENCE_SCENARIO_IDS) {
      expect(SCENARIO_IDS).not.toContain(id);
      expect(BENCHMARK_SCENARIOS).not.toContain(id);
      expect(HEADLINE_SCENARIOS).not.toContain(id);
    }
  });

  it("matches the protocol constants", () => {
    expect(TURBULENCE_SCENARIOS["turb-light"].sigmaW).toBe(0.5);
    expect(TURBULENCE_SCENARIOS["turb-moderate"].sigmaW).toBe(1.5);
    expect(TURBULENCE_SCENARIOS["turb-gusty"].sigmaW).toBe(3.0);
    expect(TURBULENCE_SCENARIOS["turb-strong"].sigmaW).toBe(2.5);
    expect(TURBULENCE_SCENARIOS["turb-strong"].meanSpeed).toBe(8);
  });

  it("builds pure Dryden params with no OU gust double-count", () => {
    const params = turbulenceParamsFor("turb-gusty", 7, {
      battery: true,
      sensors: false,
    });
    expect(params.seed).toBe(7);
    expect(params.wind.enabled).toBe(true);
    expect(params.wind.mean).toEqual([5, 0, 0]);
    expect(params.wind.gustSigma).toEqual([0, 0, 0]);
    expect(params.wind.turbulence).toEqual({
      enabled: true,
      sigmaW: 3,
      referenceAirspeed: 7,
      altitude: 5,
      rateHz: 100,
    });
    expect(params.battery.enabled).toBe(true);
    expect(params.sensors.enabled).toBe(false);
    expect(() => createDisturbanceState(params)).not.toThrow();
  });

  it("does not report turbulence as active when wind is disabled", () => {
    const params = turbulenceParamsFor("turb-gusty", 1);
    expect(isDisturbanceActive(params)).toBe(true);
    const windOff = { ...params, wind: { ...params.wind, enabled: false } };
    expect(isDisturbanceActive(windOff)).toBe(false);
  });

  it("keeps mean wind identical in the paired off-run", () => {
    const on = turbulenceParamsFor("turb-moderate", 3);
    const off = turbulenceParamsFor("turb-moderate", 3, { turbulence: false });
    expect(off.wind.mean).toEqual(on.wind.mean);
    expect(off.wind.turbulence?.enabled).toBe(false);
    expect(off.sensors).toEqual(on.sensors);
  });

  it("honours direction and raw-sensor options", () => {
    const raw = turbulenceParamsFor("turb-light", 1, {
      windDirectionDeg: 90,
      rawSensors: { ...DEFAULT_RAW_SENSOR_PARAMS, enabled: true },
    });
    expect(raw.wind.mean[0]).toBeCloseTo(0, 12);
    expect(raw.wind.mean[1]).toBeCloseTo(2, 12);
    expect(raw.rawSensors?.enabled).toBe(true);
    expect(() => createDisturbanceState(raw)).not.toThrow();
  });
});
