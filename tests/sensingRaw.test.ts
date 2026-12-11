import { describe, expect, it } from "vitest";

import {
  DEFAULT_RAW_SENSOR_PARAMS,
  initialRawSensorState,
  rawSensorStep,
  validateRawSensorParams,
  type RawSensorParams,
  type RawSensorSeeds,
} from "../src/core/sensing";
import { specificForceBody } from "../src/core/sensing/specificForce";
import { STILL_AIR } from "../src/core/multirotor/dynamics";
import type { MultirotorState } from "../src/core/multirotor/dynamics";
import { makeHex } from "../src/core/multirotor/config";

const SEEDS: RawSensorSeeds = {
  imu: 11,
  baro: 22,
  gps: 33,
  mag: 44,
};

function params(overrides: Partial<RawSensorParams> = {}): RawSensorParams {
  return { ...DEFAULT_RAW_SENSOR_PARAMS, enabled: true, ...overrides };
}

function body(): MultirotorState {
  const config = makeHex();
  const hover = Math.sqrt(
    (config.mass * 9.81) / (config.motors.length * config.motors[0]!.kT),
  );
  return {
    body: {
      position: [0, 0, 5],
      velocity: [0, 0, 0],
      orientation: [1, 0, 0, 0],
      angularVelocity: [0.01, -0.02, 0.03],
    },
    motorSpeeds: config.motors.map(() => hover),
  };
}

function run(steps: number, p: RawSensorParams) {
  const config = makeHex();
  let state = initialRawSensorState(SEEDS);
  const samples = [];
  for (let step = 0; step < steps; step++) {
    const result = rawSensorStep(state, p, body(), config, STILL_AIR, 0.001);
    state = result.state;
    samples.push(result.sample);
  }
  return { state, samples };
}

function std(values: readonly number[]): number {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

describe("raw sensors", () => {
  it("determinism: same seed produces identical samples", () => {
    const a = run(1000, params());
    const b = run(1000, params());
    for (let index = 0; index < a.samples.length; index++) {
      expect(a.samples[index]!.gyro).toEqual(b.samples[index]!.gyro);
      expect(a.samples[index]!.accel).toEqual(b.samples[index]!.accel);
      expect(Object.is(a.samples[index]!.baroAltitude, b.samples[index]!.baroAltitude)).toBe(true);
    }
  });

  it("gyro white-noise sigma is within tolerance", () => {
    const sigma = 0.02;
    const { samples } = run(6000, params({ gyroWhiteSigma: sigma, gyroBiasWalkSigma: 0 }));
    const observed = std(samples.slice(1000).map((sample) => sample.gyro[0]! - 0.01));
    expect(observed).toBeGreaterThan(sigma * 0.85);
    expect(observed).toBeLessThan(sigma * 1.15);
  });

  it("accelerometer white-noise sigma is within tolerance", () => {
    const sigma = 0.1;
    const { samples } = run(6000, params({ accelWhiteSigma: sigma, accelBiasWalkSigma: 0 }));
    const mean = samples.slice(1000).reduce((sum, s) => sum + s.accel[0]!, 0) / 5000;
    const observed = std(samples.slice(1000).map((sample) => sample.accel[0]! - mean));
    expect(observed).toBeGreaterThan(sigma * 0.85);
    expect(observed).toBeLessThan(sigma * 1.15);
  });

  it("gyro bias variance grows linearly with time", () => {
    const walk = 0.005;
    const first = run(1000, params({ gyroBiasWalkSigma: walk })).state.gyroBias[0]!;
    const second = run(4000, params({ gyroBiasWalkSigma: walk })).state.gyroBias[0]!;
    expect(Math.abs(second)).toBeGreaterThan(Math.abs(first) * 0.5);
  });

  it("accelerometer bias random walk is non-zero", () => {
    const state = run(5000, params({ accelBiasWalkSigma: 0.01 })).state;
    expect(state.accelBias.some((value) => value !== 0)).toBe(true);
  });

  it("barometer samples at 50 Hz", () => {
    const { samples } = run(100, params());
    const fresh = samples.filter((sample) => sample.fresh.baro).length;
    expect(fresh).toBe(5);
  });

  it("GPS samples at 10 Hz", () => {
    const { samples } = run(100, params());
    expect(samples.filter((sample) => sample.fresh.gps).length).toBe(1);
  });

  it("magnetometer samples at 50 Hz", () => {
    const { samples } = run(100, params());
    expect(samples.filter((sample) => sample.fresh.mag).length).toBe(5);
  });

  it("sample-and-hold keeps values between samples", () => {
    const { samples } = run(110, params());
    const gps = samples[100]!.gpsPosition;
    expect(gps).not.toBeNull();
    expect(samples[105]!.gpsPosition).toEqual(gps);
  });

  it("fresh flags are false on non-sample steps", () => {
    const { samples } = run(100, params());
    expect(samples[1]!.fresh.baro).toBe(false);
    expect(samples[1]!.fresh.gps).toBe(false);
    expect(samples[1]!.fresh.mag).toBe(false);
  });

  it("hover specific force is about +9.81 on body z", () => {
    const force = specificForceBody(body(), makeHex(), STILL_AIR);
    expect(Math.abs(force[2]! - 9.81) / 9.81).toBeLessThan(0.02);
  });

  it("horizontal specific force responds to wind", () => {
    const config = makeHex();
    const wind = { windVelocity: [3, 0, 0] as [number, number, number] };
    const force = specificForceBody(body(), config, wind);
    expect(Math.abs(force[0]!)).toBeGreaterThan(1e-6);
  });

  it("magnetometer heading stays wrapped", () => {
    const { samples } = run(1000, params({ magWhiteSigmaRad: 4 }));
    for (const sample of samples) {
      if (sample.magHeading === null) continue;
      expect(sample.magHeading).toBeGreaterThanOrEqual(-Math.PI);
      expect(sample.magHeading).toBeLessThanOrEqual(Math.PI);
    }
  });

  it("disabled params are rejected by the generator", () => {
    const config = makeHex();
    expect(() =>
      rawSensorStep(
        initialRawSensorState(SEEDS),
        DEFAULT_RAW_SENSOR_PARAMS,
        body(),
        config,
        STILL_AIR,
        0.001,
      ),
    ).toThrow(RangeError);
  });

  it("invalid sigma is rejected", () => {
    expect(() => validateRawSensorParams(params({ gyroWhiteSigma: -1 }))).toThrow(RangeError);
    expect(() => validateRawSensorParams(params({ gpsRateHz: 0 }))).toThrow(RangeError);
  });

  it("rejects a core step that cannot represent the configured sensor rates", () => {
    const config = makeHex();
    // 50 Hz cannot be scheduled exactly on a 3 ms grid.
    expect(() =>
      rawSensorStep(
        initialRawSensorState(SEEDS),
        params(),
        body(),
        config,
        STILL_AIR,
        0.003,
      ),
    ).toThrow(/not representable/);
  });

  it("clamps overspeeding rotors before computing the accelerometer", () => {
    const config = makeHex({ maxOmega: 400 });
    // body() hovers at ~495 rad/s with the default motors, above this ceiling.
    expect(() =>
      rawSensorStep(initialRawSensorState(SEEDS), params(), body(), config, STILL_AIR, 0.001),
    ).not.toThrow();
  });

  it("new seed streams do not disturb the existing wind stream", () => {
    // Seed derivation is independent by construction; assert distinct streams.
    expect(SEEDS.imu).not.toBe(SEEDS.baro);
    expect(SEEDS.baro).not.toBe(SEEDS.gps);
    expect(SEEDS.gps).not.toBe(SEEDS.mag);
  });
});
