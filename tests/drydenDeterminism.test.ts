import { describe, expect, it } from "vitest";

import {
  drydenStep,
  initialTurbulenceState,
  validateDrydenParams,
} from "../src/core/disturbance/dryden";
import {
  deriveDisturbanceSeeds,
  RAW_BARO_SEED_OFFSET,
  RAW_GPS_SEED_OFFSET,
  RAW_IMU_SEED_OFFSET,
  RAW_MAG_SEED_OFFSET,
  SENSOR_SEED_OFFSET,
  TURBULENCE_SEED_OFFSET,
  WIND_SEED_OFFSET,
} from "../src/core/disturbance/seeds";
import type { DrydenParams, WindParams } from "../src/core/disturbance/types";
import { initialWindState, windStep } from "../src/core/disturbance/wind";

const PARAMS: DrydenParams = {
  enabled: true,
  sigmaW: 1.5,
  referenceAirspeed: 7,
  altitude: 5,
  rateHz: 100,
};

function expectedVariances(): readonly [number, number, number] {
  const heightFeet = PARAMS.altitude / 0.3048;
  const shape = 0.177 + 0.000823 * heightFeet;
  const sigmaU = PARAMS.sigmaW / Math.pow(shape, 0.4);
  return [sigmaU * sigmaU, sigmaU * sigmaU, PARAMS.sigmaW * PARAMS.sigmaW];
}

function runUpdates(seed: number, count: number, dt: number): number[][] {
  const axes: [number[], number[], number[]] = [[], [], []];
  let state = initialTurbulenceState(seed);
  for (let step = 0; step < count; step++) {
    const result = drydenStep(state, PARAMS, dt);
    state = result.state;
    for (let axis = 0; axis < 3; axis++) axes[axis]!.push(result.wind[axis]!);
  }
  return axes;
}

describe("Dryden determinism and validation", () => {
  it("reproduces the stationary variance within 2%", () => {
    // The u/v channels have tau ~ 5 s, so 600 s gives only ~120 independent
    // samples (SE ~ 9%). Use 30,000 s to make the 2% gate statistically
    // meaningful rather than a lucky draw.
    const axes = runUpdates(12345, 3_000_000, 1 / PARAMS.rateHz);
    const expected = expectedVariances();
    for (const [axis, samples] of axes.entries()) {
      let sum = 0;
      for (const value of samples) sum += value;
      const mean = sum / samples.length;
      let sumSquares = 0;
      for (const value of samples) {
        const delta = value - mean;
        sumSquares += delta * delta;
      }
      const variance = sumSquares / samples.length;
      expect(Math.abs(variance / expected[axis]! - 1)).toBeLessThan(0.02);
    }
  }, 120_000);

  it("is independent of core step size at the 100 Hz update boundaries", () => {
    const outputs = [0.001, 0.002, 0.005, 0.01].map((dt) => {
      let state = initialTurbulenceState(777);
      let wind: readonly number[] = [0, 0, 0];
      const stepsPerUpdate = Math.round(1 / (PARAMS.rateHz * dt));
      for (let update = 0; update < 200; update++) {
        for (let step = 0; step < stepsPerUpdate; step++) {
          const result = drydenStep(state, PARAMS, dt);
          state = result.state;
          wind = result.wind;
        }
      }
      return wind;
    });
    for (const wind of outputs.slice(1)) expect(wind).toEqual(outputs[0]);
  });

  it("rejects a core step that cannot represent the update rate", () => {
    // 100 Hz cannot be scheduled exactly on a 3 ms grid.
    expect(() => drydenStep(initialTurbulenceState(1), PARAMS, 0.003)).toThrow(RangeError);
  });

  it("is byte-identical for the same seed", () => {
    const a = runUpdates(4242, 2_000, 0.001);
    const b = runUpdates(4242, 2_000, 0.001);
    expect(b).toEqual(a);
  });

  it("derives an independent stream without moving any v1.1 stream", () => {
    const seeds = deriveDisturbanceSeeds(12345);
    expect(seeds).toEqual({
      wind: 3_283_241_497,
      sensors: 3_120_147_178,
      rawImu: 3_303_090_891,
      rawBaro: 2_642_899_407,
      rawGps: 1_854_135_096,
      rawMag: 2_462_205_443,
      turbulence: 2_788_935_888,
    });
    for (const offset of [
      WIND_SEED_OFFSET, SENSOR_SEED_OFFSET, RAW_IMU_SEED_OFFSET,
      RAW_BARO_SEED_OFFSET, RAW_GPS_SEED_OFFSET, RAW_MAG_SEED_OFFSET,
    ]) {
      expect(TURBULENCE_SEED_OFFSET).not.toBe(offset);
    }
  });

  it("consumes no PRNG and is inert when turbulence is present but disabled", () => {
    const base: WindParams = {
      enabled: true,
      mean: [1, 2, 3],
      gustSigma: [0.5, 0.5, 0.2],
      correlationTime: 2,
      cosineGust: null,
    };
    const enabled = { ...base, turbulence: PARAMS };
    const disabled = { ...base, turbulence: { ...PARAMS, enabled: false } };
    // Ten 1 ms steps make exactly one 100 Hz filter update.
    const advance = (params: WindParams): ReturnType<typeof windStep> => {
      let state = initialWindState(99);
      let result = windStep(state, params, 0.001);
      for (let step = 1; step < 10; step++) {
        state = result.state;
        result = windStep(state, params, 0.001);
      }
      return result;
    };
    const first = advance(enabled);
    const second = advance(disabled);
    const third = advance(base);
    expect(first.wind[0]).not.toBe(second.wind[0]);
    expect(second.wind).toEqual(third.wind);
    expect(second.state).toEqual(third.state);
  });

  it("rejects invalid turbulence parameters", () => {
    expect(() => validateDrydenParams({ ...PARAMS, sigmaW: 0 })).toThrow(RangeError);
    expect(() => validateDrydenParams({ ...PARAMS, altitude: -1 })).toThrow(RangeError);
    expect(() => validateDrydenParams({ ...PARAMS, rateHz: 0 })).toThrow(RangeError);
    expect(() => validateDrydenParams({ ...PARAMS, referenceAirspeed: 0 })).toThrow(RangeError);
  });
});
