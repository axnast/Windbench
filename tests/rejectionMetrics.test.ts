import { describe, expect, it } from "vitest";

import { defaultControllerParams } from "../src/core/control/controller";
import { makeHex } from "../src/core/multirotor/config";
import {
  collectRejectionMetrics,
  runArm,
  type RejectionSample,
} from "../src/core/evaluation/rejection";

function sample(overrides: Partial<RejectionSample> = {}): RejectionSample {
  return {
    time: 20,
    position: [0, 0, 5],
    tilt: 0,
    angularRate: 0,
    motorSpeeds: [0, 0],
    saturated: false,
    contacted: false,
    failure: null,
    observerError: null,
    ...overrides,
  };
}

describe("protocol §5 rejection metrics", () => {
  it("uses the 3-D setpoint error over [10, 120) s only", () => {
    const metrics = collectRejectionMetrics([
      sample({ time: 9.999, position: [100, 0, 5] }),
      sample({ time: 10, position: [3, 4, 5] }),
      sample({ time: 119.999, position: [0, 0, 8] }),
      sample({ time: 120, position: [1000, 0, 5] }),
    ]);
    expect(metrics.rms3d).toBeCloseTo(Math.sqrt(17), 12);
    expect(metrics.rmsHoriz).toBeCloseTo(Math.sqrt(12.5), 12);
    expect(metrics.p95Horiz).toBeCloseTo(5, 12);
    expect(metrics.disturbanceEstimateRms).toBe(null);
  });

  it("defines p95 as a sorted-window quantile, not a tail maximum", () => {
    const samples = Array.from({ length: 100 }, (_, index) =>
      sample({ position: [index / 10, 0, 5] }));
    const metrics = collectRejectionMetrics(samples);
    const expectedRms = Math.sqrt(
      samples.reduce((sum, item) => sum + item.position[0]! ** 2, 0) / 100,
    );
    expect(metrics.rmsHoriz).toBeCloseTo(expectedRms, 12);
    expect(metrics.p95Horiz).toBeCloseTo(9.4, 12);
  });

  it("counts hard failures and sustained saturation only after 5 s", () => {
    const samples: RejectionSample[] = [
      sample({ time: 1, saturated: true }),
      sample({ time: 6, saturated: true }),
      sample({ time: 7, saturated: true }),
      sample({ time: 8, saturated: false }),
      sample({ time: 9, saturated: false }),
      sample({ time: 10, failure: "ground contact" }),
    ];
    const metrics = collectRejectionMetrics(samples);
    // The failure rule uses t >= 5 s: 2 of 5 saturated there is over 20%.
    expect(metrics.failures).toBe(2);
    // The reported metric is the §5 window fraction; only t=10 is in it.
    expect(metrics.saturatedFraction).toBe(0);
  });

  it("reports the saturation fraction over the §5 metric window", () => {
    const metrics = collectRejectionMetrics([
      sample({ time: 9.999, saturated: true }),
      sample({ time: 10, saturated: true }),
      sample({ time: 11, saturated: false }),
      sample({ time: 12, saturated: false }),
      sample({ time: 120, saturated: true }),
    ]);
    expect(metrics.saturatedFraction).toBeCloseTo(1 / 3, 12);
  });

  it("takes tilt and rate over the whole run, not just the metric window", () => {
    const metrics = collectRejectionMetrics([
      sample({ time: 1, tilt: 0.5, angularRate: 4 }),
      sample({ time: 20, tilt: 0.1, angularRate: 1 }),
    ]);
    expect(metrics.maxTilt).toBeCloseTo(0.5, 12);
    expect(metrics.peakRate).toBeCloseTo(4, 12);
  });

  it("defines activity and jitter from per-motor speed differences", () => {
    const metrics = collectRejectionMetrics([
      sample({ motorSpeeds: [0, 0] }),
      sample({ motorSpeeds: [1, 2] }),
      sample({ motorSpeeds: [3, 6] }),
    ]);
    expect(metrics.actuatorActivity).toBeCloseTo(3, 12);
    // Jitter is the std of Δω/dt in rad/s², not of Δω per step.
    expect(metrics.jitter).toBeCloseTo(1000 * Math.sqrt(1.1875), 9);
  });

  it("excludes pre-window speed changes from activity and jitter", () => {
    const metrics = collectRejectionMetrics([
      sample({ time: 9, motorSpeeds: [0, 0] }),
      sample({ time: 9.5, motorSpeeds: [1000, 1000] }),
      sample({ time: 10, motorSpeeds: [1001, 1001] }),
      sample({ time: 10.001, motorSpeeds: [1002, 1002] }),
    ]);
    // Only the two window steps count: (1 + 1) and (1 + 1), mean 2.
    expect(metrics.actuatorActivity).toBeCloseTo(2, 12);
    expect(metrics.jitter).toBeCloseTo(0, 12);
  });

  it("computes observer error RMS only when the signal exists", () => {
    const empty = collectRejectionMetrics([
      sample({ observerError: null }),
    ]);
    expect(empty.disturbanceEstimateRms).toBe(null);
    const withErrors = collectRejectionMetrics([
      sample({ observerError: 3 }),
      sample({ observerError: 4 }),
    ]);
    expect(withErrors.disturbanceEstimateRms).toBeCloseTo(Math.sqrt(12.5), 12);
  });

  it("runs a short dev arm through the shared simulateStep loop", () => {
    const config = makeHex({ groundPlane: true });
    const metrics = runArm({
      scenario: "turb-light",
      seed: 1,
      gains: defaultControllerParams(config),
      feedback: "truth",
      arm: "off",
      turbulence: true,
      // The metric window starts at 10 s, so 12 s is the shortest useful arm.
      steps: 12_000,
    });
    expect(metrics.failures).toBe(0);
    expect(Number.isFinite(metrics.rms3d)).toBe(true);
    expect(metrics.rms3d).toBeGreaterThan(0);
  });

  it("runs the observer arm and reports its estimation error", () => {
    const config = makeHex({ groundPlane: true });
    const metrics = runArm({
      scenario: "turb-light",
      seed: 1,
      gains: defaultControllerParams(config),
      feedback: "truth",
      arm: "dob",
      turbulence: true,
      steps: 12_000,
    });
    expect(metrics.failures).toBe(0);
    expect(metrics.disturbanceEstimateRms).not.toBe(null);
    expect(Number.isFinite(metrics.disturbanceEstimateRms!)).toBe(true);
  });

  it("refuses the observer with legacy feedback and INDI entirely", () => {
    const config = makeHex({ groundPlane: true });
    const base = {
      scenario: "turb-light" as const,
      seed: 1,
      gains: defaultControllerParams(config),
      turbulence: true,
      steps: 10,
    };
    expect(() => runArm({ ...base, feedback: "legacy", arm: "dob" }))
      .toThrow(RangeError);
    expect(() => runArm({ ...base, feedback: "truth", arm: "indi" }))
      .toThrow(RangeError);
  });
});
