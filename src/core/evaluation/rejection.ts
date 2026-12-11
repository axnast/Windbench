/**
 * Pure evaluation harness for the v1.2 pre-registered protocol. It adds no
 * physics: every step goes through the shared `simulateStep`, exactly as the
 * viewer and the M6 cost suite do. Metric definitions live in
 * `docs/v1.2-protocol.md` §5 and are pinned by tests/rejectionMetrics.test.ts.
 *
 * M4 implements `off` and `dob`; `indi` is reserved for M5 and throws.
 */

import { defaultControllerParams, initialControllerState } from "../control/controller";
import { DEFAULT_OBSERVER_PARAMS } from "../control/disturbanceObserver";
import type { ControllerParams } from "../control/types";
import { REALISTIC_PACK } from "../disturbance/battery";
import { createDisturbanceState } from "../disturbance/step";
import {
  turbulenceParamsFor,
  type TurbulenceScenarioId,
} from "../disturbance/turbulenceScenarios";
import type { DisturbanceParams } from "../disturbance/types";
import { DEV_SEEDS, tiltOf } from "../tuning/cost";
import {
  quatNormalize,
  quatRotateVector,
  QUAT_IDENTITY,
  type Quat,
} from "../math/quat";
import type { Vec3 } from "../math/vec3";
import { specificForceBody } from "../sensing/specificForce";
import {
  hoverMotorSpeeds,
  makeHex,
} from "../multirotor/config";
import type { MultirotorConfig } from "../multirotor/config";
import type { MultirotorState } from "../multirotor/dynamics";
import {
  COMPLEMENTARY_DEFAULTS,
  DEFAULT_RAW_SENSOR_PARAMS,
  ESKF_DEFAULTS,
} from "../sensing/types";
import type { EstimatorParams, RawSensorParams } from "../sensing/types";
import {
  simulateStep,
  type CoreState,
} from "../simulation/loop";

export const REJECTION_DT = 0.001;
export const REJECTION_STEPS = 120_000;
export const METRICS_START_S = 10;
export const METRICS_END_S = 120;
export const SATURATION_START_S = 5;
export const SATURATION_THRESHOLD = 0.2;
export const DIVERGENCE_LIMIT = 100;
export const HOVER_SETPOINT: Vec3 = [0, 0, 5];

export type RejectionFeedback = "truth" | "legacy" | "complementary" | "eskf";
export type RejectionArm = "off" | "dob" | "indi";

export const REJECTION_FEEDBACKS = [
  "truth", "legacy", "complementary", "eskf",
] as const satisfies readonly RejectionFeedback[];

export interface RejectionArmOptions {
  readonly scenario: TurbulenceScenarioId;
  readonly seed: number;
  readonly gains: ControllerParams;
  readonly feedback: RejectionFeedback;
  readonly arm: RejectionArm;
  /** false gives the paired off-run with identical mean wind. */
  readonly turbulence: boolean;
  /** Dev-only short runs; the protocol fixes 120,000 steps. */
  readonly steps?: number;
}

export interface RejectionMetrics {
  /** 3-D RMS error vs [0,0,5], m. */
  readonly rms3d: number;
  /** Horizontal RMS error, m. */
  readonly rmsHoriz: number;
  /** 95th percentile horizontal error, m. */
  readonly p95Horiz: number;
  readonly failures: number;
  /** Max angle between body +z and world +z, rad. */
  readonly maxTilt: number;
  /** Max |omega|, rad/s. */
  readonly peakRate: number;
  /** Mean sum of per-step |delta omega| over all motors, rad/s per step. */
  readonly actuatorActivity: number;
  /** Std of per-step per-motor delta omega, rad/s^2 (v1.1 definition). */
  readonly jitter: number;
  readonly saturatedFraction: number;
  /** RMS |d_hat - d_true|, m/s^2; null until an observer is present. */
  readonly disturbanceEstimateRms: number | null;
}

export interface RejectionSample {
  readonly time: number;
  readonly position: Vec3;
  readonly tilt: number;
  readonly angularRate: number;
  readonly motorSpeeds: readonly number[];
  readonly saturated: boolean;
  readonly contacted: boolean;
  readonly failure: string | null;
  /** M4+: |d_hat - d_true| in m/s^2; null until an observer is present. */
  readonly observerError: number | null;
}

function initialMultirotor(config: MultirotorConfig): MultirotorState {
  return {
    body: {
      position: [...HOVER_SETPOINT] as Vec3,
      velocity: [0, 0, 0],
      orientation: [...QUAT_IDENTITY] as Quat,
      angularVelocity: [0, 0, 0],
    },
    motorSpeeds: hoverMotorSpeeds(config),
  };
}

function disturbanceOptions(
  feedback: RejectionFeedback,
  turbulence: boolean,
): Parameters<typeof turbulenceParamsFor>[2] {
  const raw: RawSensorParams | undefined =
    feedback === "complementary" || feedback === "eskf"
      ? { ...DEFAULT_RAW_SENSOR_PARAMS, enabled: true }
      : undefined;
  return {
    sensors: feedback === "legacy",
    battery: true,
    pack: REALISTIC_PACK,
    stateOfCharge: 1,
    turbulence,
    ...(raw === undefined ? {} : { rawSensors: raw }),
  };
}

function estimatorFor(feedback: RejectionFeedback): EstimatorParams | null {
  if (feedback === "complementary") return COMPLEMENTARY_DEFAULTS;
  if (feedback === "eskf") return ESKF_DEFAULTS;
  return null;
}

/** Lazily yields one sample per core step; no trace is retained in memory. */
export function* rejectionSamples(
  options: RejectionArmOptions,
): Generator<RejectionSample> {
  if (options.arm === "indi") {
    throw new RangeError("rejection arm indi is not implemented until M5");
  }
  if (options.arm === "dob" && options.feedback === "legacy") {
    throw new RangeError("the observer requires an accelerometer: legacy feedback has none");
  }
  const config = makeHex({ groundPlane: true });
  const estimator = estimatorFor(options.feedback);
  const params: DisturbanceParams = turbulenceParamsFor(
    options.scenario,
    options.seed,
    disturbanceOptions(options.feedback, options.turbulence),
  );
  const plant = {
    config,
    params: options.gains,
    ...(estimator === null ? {} : { estimator }),
    ...(options.arm === "dob" ? { observer: DEFAULT_OBSERVER_PARAMS } : {}),
  };
  let state: CoreState = {
    multirotor: initialMultirotor(config),
    controller: initialControllerState(),
    disturbance: createDisturbanceState(params),
    disturbanceParams: params,
    diagnostics: null,
    trueConfig: config,
  };
  const steps = options.steps ?? REJECTION_STEPS;
  let lastThrust = 0;

  for (let step = 0; step < steps; step++) {
    const result = simulateStep(state, plant, { position: HOVER_SETPOINT, yaw: 0 }, REJECTION_DT);
    const position = result.state.body.position;
    const velocity = result.state.body.velocity;
    const nonfinite = [...position, ...velocity].some((value) => !Number.isFinite(value));
    const divergent = [...position, ...velocity]
      .some((value) => Math.abs(value) > DIVERGENCE_LIMIT);
    const contacted = result.ground?.contacted === true;
    const failure = nonfinite
      ? "non-finite state"
      : divergent
        ? "divergent state"
        : contacted
          ? "ground contact"
          : null;

    let observerError: number | null = null;
    const estimate = result.observer?.disturbance;
    if (estimate !== undefined) {
      // d_true from plant truth, using the same thrust the observer used.
      // Gravity cancels between the measured and commanded accelerations.
      const q = quatNormalize(state.multirotor.body.orientation);
      const measured = quatRotateVector(
        q,
        specificForceBody(state.multirotor, result.trueConfig, result.environment),
      );
      const commanded = quatRotateVector(q, [0, 0, lastThrust / options.gains.mass]);
      observerError = Math.hypot(
        estimate[0] - (measured[0] - commanded[0]),
        estimate[1] - (measured[1] - commanded[1]),
        estimate[2] - (measured[2] - commanded[2]),
      );
    }

    yield {
      time: (step + 1) * REJECTION_DT,
      position,
      tilt: tiltOf(result.state),
      angularRate: Math.hypot(...result.state.body.angularVelocity),
      motorSpeeds: result.state.motorSpeeds,
      saturated: result.lastMix.saturated,
      contacted,
      failure,
      observerError,
    };

    if (failure !== null) return;
    lastThrust = result.last.wrench[0]!;
    state = {
      ...state,
      multirotor: result.state,
      controller: result.controller,
      disturbance: result.disturbance,
      diagnostics: result.diagnostics,
      trueConfig: result.trueConfig,
      ...(result.estimator === undefined ? {} : { estimator: result.estimator }),
      ...(result.measurementHistory === undefined
        ? {}
        : { measurementHistory: result.measurementHistory }),
    };
  }
}

/** Accumulate protocol §5 metrics from a lazily supplied step stream. */
export function collectRejectionMetrics(
  samples: Iterable<RejectionSample>,
): RejectionMetrics {
  let sumSq = 0;
  let sumHorizSq = 0;
  let count = 0;
  let failures = 0;
  let maxTilt = 0;
  let peakRate = 0;
  let activitySum = 0;
  let jitterSum = 0;
  let jitterSq = 0;
  let jitterCount = 0;
  let sustainedSteps = 0;
  let saturatedSteps = 0;
  let windowSaturatedSteps = 0;
  let estimateSq = 0;
  let estimateCount = 0;
  const horizontal: number[] = [];
  let previousSpeeds: readonly number[] | null = null;

  for (const sample of samples) {
    if (sample.failure !== null) failures++;
    maxTilt = Math.max(maxTilt, sample.tilt);
    peakRate = Math.max(peakRate, sample.angularRate);
    if (sample.time >= SATURATION_START_S) {
      sustainedSteps++;
      if (sample.saturated) saturatedSteps++;
    }
    const inWindow =
      sample.time >= METRICS_START_S && sample.time < METRICS_END_S;
    if (inWindow && previousSpeeds !== null) {
      for (let motor = 0; motor < sample.motorSpeeds.length; motor++) {
        const delta = sample.motorSpeeds[motor]! - previousSpeeds[motor]!;
        // §5: actuator activity is |Δω| (rad/s per step); jitter is the
        // standard deviation of the per-step rate Δω/dt (rad/s²).
        activitySum += Math.abs(delta);
        const rateDelta = delta / REJECTION_DT;
        jitterSum += rateDelta;
        jitterSq += rateDelta * rateDelta;
        jitterCount++;
      }
    }
    previousSpeeds = sample.motorSpeeds;

    if (inWindow) {
      if (sample.saturated) windowSaturatedSteps++;
      const p = sample.position;
      const error = Math.hypot(p[0], p[1], p[2] - HOVER_SETPOINT[2]);
      sumSq += error * error;
      const horizontalError = Math.hypot(p[0], p[1]);
      sumHorizSq += horizontalError * horizontalError;
      horizontal.push(horizontalError);
      count++;
      if (sample.observerError !== null) {
        estimateSq += sample.observerError * sample.observerError;
        estimateCount++;
      }
    }
  }

  // A1's sustained-saturation rule starts at 5 s ...
  const failureSaturatedFraction =
    sustainedSteps > 0 ? saturatedSteps / sustainedSteps : 0;
  if (failureSaturatedFraction > SATURATION_THRESHOLD) failures++;
  // ... while the reported §5 metric is the fraction of the metric window.
  const saturatedFraction = count > 0 ? windowSaturatedSteps / count : 0;
  horizontal.sort((a, b) => a - b);
  const p95Index = horizontal.length > 0
    ? Math.min(horizontal.length - 1, Math.ceil(0.95 * horizontal.length) - 1)
    : 0;
  const meanJitter = jitterCount > 0 ? jitterSum / jitterCount : 0;
  const jitterVariance = jitterCount > 1
    ? Math.max(0, jitterSq / jitterCount - meanJitter * meanJitter)
    : 0;
  return {
    rms3d: count > 0 ? Math.sqrt(sumSq / count) : 0,
    rmsHoriz: count > 0 ? Math.sqrt(sumHorizSq / count) : 0,
    p95Horiz: horizontal[p95Index] ?? 0,
    failures,
    maxTilt,
    peakRate,
    actuatorActivity: count > 0 ? activitySum / count : 0,
    jitter: Math.sqrt(jitterVariance),
    saturatedFraction,
    disturbanceEstimateRms: estimateCount > 0
      ? Math.sqrt(estimateSq / estimateCount)
      : null,
  };
}

export function runArm(options: RejectionArmOptions): RejectionMetrics {
  return collectRejectionMetrics(rejectionSamples(options));
}

export interface PairedRejectionResult {
  readonly on: RejectionMetrics;
  readonly off: RejectionMetrics;
  readonly ratio: number;
}

/** Paired turbulence-on/off run; the ratio isolates the stochastic wind. */
export function runPaired(
  options: Omit<RejectionArmOptions, "turbulence">,
): PairedRejectionResult {
  const on = runArm({ ...options, turbulence: true });
  const off = runArm({ ...options, turbulence: false });
  return { on, off, ratio: on.rms3d / off.rms3d };
}

export interface PairedAggregate {
  readonly meanRatio: number;
  readonly improvingSeeds: number;
  readonly seeds: number;
}

/** Protocol §5: report the mean and the count of individually improved seeds. */
export function aggregatePaired(
  pairs: readonly PairedRejectionResult[],
): PairedAggregate {
  if (pairs.length === 0) return { meanRatio: 0, improvingSeeds: 0, seeds: 0 };
  const sum = pairs.reduce((total, pair) => total + pair.ratio, 0);
  return {
    meanRatio: sum / pairs.length,
    improvingSeeds: pairs.filter((pair) => pair.ratio < 1).length,
    seeds: pairs.length,
  };
}

/** Frozen dev-seed harness convenience; never expands to held-out seeds. */
export function defaultGains(): ControllerParams {
  return defaultControllerParams(makeHex({ groundPlane: true }));
}

export { DEV_SEEDS };
