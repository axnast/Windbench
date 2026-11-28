import { describe, expect, it } from "vitest";

import {
  ESKF_DEFAULTS,
  createEstimatorState,
  estimatorStep,
  type EskfState,
  type RawSensors,
} from "../../src/core/sensing";

function run(
  seed: number,
  steps: number,
  gyro: readonly [number, number, number] = [0.01, -0.02, 0.005],
): { bias: number; drift: number } {
  let state = createEstimatorState(ESKF_DEFAULTS) as EskfState;
  const step = 0.001;
  let drift = 0;
  for (let index = 0; index < steps; index++) {
    const t = index * step;
    const noise = Math.sin(t * (1 + seed * 0.01)) * 0.2;
    const sample: RawSensors = {
      time: t,
      gyro,
      accel: [0, 0, 9.81],
      baroAltitude: 5,
      gpsPosition: index > steps / 2 ? null : [noise, 0, 5],
      gpsVelocity: index > steps / 2 ? null : [0, 0, 0],
      magHeading: 0,
      fresh: {
        baro: index % 20 === 0,
        gps: index % 100 === 0,
        mag: index % 20 === 0,
      },
    };
    state = estimatorStep(state, ESKF_DEFAULTS, sample, step).state as EskfState;
    if (index === steps - 1) drift = Math.hypot(...state.data.position);
  }
  return { bias: state.data.gyroBias[0]!, drift };
}

describe("ES-EKF long-run consistency", () => {
  it("learns a constant gyro bias across seeds", () => {
    const biases = [1, 2, 3, 4, 5].map((seed) => run(seed, 120_000).bias);
    const mean = biases.reduce((sum, value) => sum + value, 0) / biases.length;
    expect(mean).toBeGreaterThan(0.005);
    expect(mean).toBeLessThan(0.03);
  });

  it("stays bounded through a long GPS outage", () => {
    const drifts = [1, 2, 3, 4, 5].map((seed) => run(seed, 60_000, [0, 0, 0]).drift);
    expect(Math.max(...drifts)).toBeLessThan(20);
  });
}, 300_000);
