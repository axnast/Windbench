import { describe, expect, it } from "vitest";

import { quatToEulerZYX } from "../src/core/math/quat";
import {
  ESKF_DEFAULTS,
  createEstimatorState,
  estimatorStep,
  type EskfParams,
  type RawSensors,
} from "../src/core/sensing";

type Eskf = Extract<ReturnType<typeof createEstimatorState>, { kind: "eskf" }>;

function raw(overrides: Partial<RawSensors> = {}): RawSensors {
  return {
    time: 0,
    gyro: [0, 0, 0],
    accel: [0, 0, 9.81],
    baroAltitude: 5,
    gpsPosition: [0, 0, 5],
    gpsVelocity: [0, 0, 0],
    magHeading: 0,
    fresh: { baro: false, gps: false, mag: false },
    ...overrides,
  };
}

function params(overrides: Partial<EskfParams> = {}): EskfParams {
  return { ...ESKF_DEFAULTS, ...overrides };
}

function run(steps: number, dt: number, p: EskfParams, sample: (step: number) => RawSensors): Eskf {
  let state = createEstimatorState(p) as Eskf;
  for (let step = 0; step < steps; step++) {
    state = estimatorStep(state, p, sample(step), dt).state as Eskf;
  }
  return state;
}

const periodic = (step: number, overrides: Partial<RawSensors> = {}): RawSensors =>
  raw({
    fresh: { baro: step % 20 === 0, gps: step % 100 === 0, mag: step % 20 === 0 },
    ...overrides,
  });

describe("ES-EKF", () => {
  it("initialises and stays level in a static scenario", () => {
    const state = run(5000, 0.001, params(), (step) => periodic(step));
    const euler = quatToEulerZYX(state.data.orientation);
    expect(Math.abs(euler[0])).toBeLessThan(0.01);
    expect(Math.abs(euler[1])).toBeLessThan(0.01);
    expect(state.data.initialized).toBe(true);
  });

  it("keeps covariance symmetric with a positive diagonal", () => {
    const state = run(2000, 0.001, params(), (step) => periodic(step));
    const p = state.data.covariance;
    for (let row = 0; row < 15; row++) {
      expect(p[row * 15 + row]!).toBeGreaterThan(0);
      for (let col = 0; col < 15; col++) {
        expect(Math.abs(p[row * 15 + col]! - p[col * 15 + row]!)).toBeLessThan(1e-9);
      }
    }
  });

  it("reduces position error with GPS updates", () => {
    const state = run(2000, 0.001, params(), (step) => periodic(step, { gpsPosition: [3, 0, 5] }));
    expect(Math.abs(state.data.position[0]! - 3)).toBeLessThan(0.1);
  });

  it("converges altitude with barometer updates", () => {
    const state = run(5000, 0.001, params(), (step) => periodic(step, { baroAltitude: 7 }));
    expect(Math.abs(state.data.position[2]! - 7)).toBeLessThan(0.3);
  });

  it("grows covariance during GPS dropout without diverging", () => {
    const before = run(1000, 0.001, params(), (step) => periodic(step));
    const early = before.data.covariance[0]!;
    const after = run(6000, 0.001, params(), (step) =>
      periodic(step, step > 1000 ? { gpsPosition: null, gpsVelocity: null } : {}),
    );
    expect(after.data.covariance[0]!).toBeGreaterThan(early);
    expect(Math.hypot(...after.data.position)).toBeLessThan(20);
  });

  it("is deterministic", () => {
    const sample = (step: number): RawSensors => periodic(step);
    const a = run(1000, 0.001, params(), sample);
    const b = run(1000, 0.001, params(), sample);
    for (let index = 0; index < 3; index++) {
      expect(Object.is(a.data.position[index]!, b.data.position[index]!)).toBe(true);
    }
    expect([...a.data.covariance]).toEqual([...b.data.covariance]);
  });

  it("survives stress noise without NaN or reset", () => {
    const state = run(10_000, 0.001, params(), (step) =>
      periodic(step, {
        gyro: [0.5 * Math.sin(step * 0.1), 0.5 * Math.cos(step * 0.1), 0],
        accel: [Math.sin(step * 0.05), Math.cos(step * 0.05), 9.81],
      }),
    );
    expect([...state.data.position, ...state.data.velocity].every(Number.isFinite)).toBe(true);
  });

  it("reports a finite position sigma", () => {
    let state = createEstimatorState(params()) as Eskf;
    const result = estimatorStep(state, params(), raw(), 0.001);
    state = result.state as Eskf;
    expect(result.diagnostics.positionSigmaM).not.toBeNull();
    expect(Number.isFinite(result.diagnostics.positionSigmaM!)).toBe(true);
  });
});
