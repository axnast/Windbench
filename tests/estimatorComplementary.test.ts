import { describe, expect, it } from "vitest";

import { quatToEulerZYX } from "../src/core/math/quat";
import {
  COMPLEMENTARY_DEFAULTS,
  createEstimatorState,
  estimatorStep,
  type ComplementaryParams,
  type RawSensors,
} from "../src/core/sensing";

type CompState = Extract<ReturnType<typeof createEstimatorState>, { kind: "complementary" }>;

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

function params(overrides: Partial<ComplementaryParams> = {}): ComplementaryParams {
  return { ...COMPLEMENTARY_DEFAULTS, ...overrides };
}

function run(
  steps: number,
  dt: number,
  p: ComplementaryParams,
  sample: (step: number) => RawSensors,
): CompState {
  let state = createEstimatorState(p) as CompState;
  for (let step = 0; step < steps; step++) {
    state = estimatorStep(state, p, sample(step), dt).state as CompState;
  }
  return state;
}

describe("complementary estimator", () => {
  it("initialises position from GPS and barometer", () => {
    const state = run(1, 0.001, params(), () =>
      raw({ gpsPosition: [2, -1, 5], baroAltitude: 5, fresh: { baro: true, gps: true, mag: true } }),
    );
    expect(state.data.position[0]).toBeCloseTo(2, 6);
    expect(state.data.position[1]).toBeCloseTo(-1, 6);
    expect(state.data.position[2]).toBeCloseTo(5, 6);
    expect(state.data.initialized).toBe(true);
  });

  it("initialises a tilted first sample with the correct sign", () => {
    const roll = (20 * Math.PI) / 180;
    const state = run(1, 0.001, params(), () =>
      raw({ accel: [0, 9.81 * Math.sin(roll), 9.81 * Math.cos(roll)] }),
    );
    const euler = quatToEulerZYX(state.data.orientation);
    expect(euler[0]).toBeCloseTo(roll, 3);
  });

  it("stays level with static level measurements", () => {
    const state = run(10_000, 0.001, params(), (step) =>
      raw({ fresh: { baro: step % 20 === 0, gps: step % 100 === 0, mag: step % 20 === 0 } }),
    );
    const euler = quatToEulerZYX(state.data.orientation);
    expect(Math.abs(euler[0])).toBeLessThan(0.0035);
    expect(Math.abs(euler[1])).toBeLessThan(0.0035);
  });

  it("converges from a level estimate to a +20 degree roll truth", () => {
    const roll = (20 * Math.PI) / 180;
    const accel = [0, 9.81 * Math.sin(roll), 9.81 * Math.cos(roll)] as [number, number, number];
    const state = run(10_000, 0.001, params(), (step) =>
      raw({ accel: step === 0 ? [0, 0, 9.81] : accel }),
    );
    const euler = quatToEulerZYX(state.data.orientation);
    expect(Math.abs(euler[0] - roll)).toBeLessThan(0.1);
  });

  it("converges from a level estimate to a -20 degree pitch truth", () => {
    const pitch = (-20 * Math.PI) / 180;
    const accel = [-9.81 * Math.sin(pitch), 0, 9.81 * Math.cos(pitch)] as [number, number, number];
    const state = run(10_000, 0.001, params(), (step) =>
      raw({ accel: step === 0 ? [0, 0, 9.81] : accel }),
    );
    const euler = quatToEulerZYX(state.data.orientation);
    expect(Math.abs(euler[1] - pitch)).toBeLessThan(0.1);
  });

  it("learns a constant gyro bias", () => {
    const bias = 0.02;
    const state = run(120_000, 0.001, params(), () =>
      raw({ gyro: [bias, 0, 0], fresh: { baro: false, gps: false, mag: false } }),
    );
    expect(Math.abs(state.data.gyroBias[0]! - bias)).toBeLessThan(0.01);
  });

  it("converges to a constant barometer offset", () => {
    const state = run(60_000, 0.001, params(), (step) =>
      raw({
        baroAltitude: 5.4,
        fresh: { baro: step % 20 === 0, gps: step % 100 === 0, mag: false },
      }),
    );
    expect(state.data.baroBias).toBeGreaterThan(0.05);
    expect(Math.abs(state.data.position[2]! - 5)).toBeLessThan(0.1);
  });

  it("stays bounded during a GPS dropout", () => {
    const state = run(5000, 0.001, params(), () =>
      raw({ gpsPosition: null, gpsVelocity: null, fresh: { baro: false, gps: false, mag: false } }),
    );
    expect(Math.hypot(...state.data.position)).toBeLessThan(20);
  });

  it("survives stress noise without NaN", () => {
    const state = run(30_000, 0.001, params(), (step) =>
      raw({
        gyro: [0.5 * Math.sin(step), -0.5 * Math.cos(step), 0.1],
        accel: [2 * Math.sin(step * 0.7), 2 * Math.cos(step * 0.7), 9.81],
        baroAltitude: 5 + Math.sin(step * 0.1),
        fresh: { baro: step % 20 === 0, gps: step % 100 === 0, mag: step % 20 === 0 },
      }),
    );
    expect([...state.data.position, ...state.data.velocity, ...state.data.orientation].every(Number.isFinite)).toBe(true);
  });

  it("is deterministic", () => {
    const sample = (step: number): RawSensors =>
      raw({ gyro: [0.01 * Math.sin(step), 0, 0], fresh: { baro: step % 20 === 0, gps: false, mag: false } });
    const a = run(2000, 0.001, params(), sample);
    const b = run(2000, 0.001, params(), sample);
    for (let index = 0; index < 3; index++) {
      expect(Object.is(a.data.position[index]!, b.data.position[index]!)).toBe(true);
      expect(Object.is(a.data.orientation[index + 1]!, b.data.orientation[index + 1]!)).toBe(true);
    }
  });

  it("resets on a non-finite sample", () => {
    let state = createEstimatorState(params()) as CompState;
    state = estimatorStep(state, params(), raw(), 0.001).state as CompState;
    const result = estimatorStep(state, params(), raw({ accel: [Number.NaN, 0, 0] }), 0.001);
    expect((result.state as CompState).data.resetCount).toBeGreaterThan(0);
    expect(Number.isFinite(result.measurement.position[0])).toBe(true);
  });

  it("skips accelerometer correction in free fall", () => {
    const state = run(1000, 0.001, params(), () => raw({ accel: [0, 0, 0] }));
    const euler = quatToEulerZYX(state.data.orientation);
    expect(Math.abs(euler[0])).toBeLessThan(1e-9);
  });
});
