/**
 * Complementary / Mahony-style estimator.
 *
 * Attitude integrates bias-corrected gyro rates and is corrected by the
 * accelerometer gravity direction and magnetometer heading. Position and
 * velocity integrate body specific force rotated into the world frame, and
 * are corrected only on fresh barometer/GPS samples.
 *
 * Sign convention, pinned by tests: with a level estimate and a +roll truth,
 * `e = a_n × v_est` is positive about body +x and the correction increases
 * roll rate. The opposite sign diverges.
 */

import { QUAT_IDENTITY } from "../math/quat";
import {
  quatConjugate,
  quatDerivative,
  quatFromAxisAngle,
  quatMultiply,
  quatNormalize,
  quatRotateVector,
  quatToEulerZYX,
} from "../math/quat";
import type { Quat } from "../math/quat";
import type { Vec3 } from "../math/vec3";
import type {
  ComplementaryData,
  ComplementaryParams,
  EstimatorDiagnostics,
  EstimatorStepResult,
  RawSensors,
} from "./types";

const GRAVITY: Vec3 = [0, 0, -9.81];

function normalize(v: Vec3): Vec3 | null {
  const length = Math.hypot(v[0], v[1], v[2]);
  if (!Number.isFinite(length) || length < 1e-9) return null;
  return [v[0] / length, v[1] / length, v[2] / length];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function clamp(value: number, limit: number): number {
  return Math.min(limit, Math.max(-limit, value));
}

function finiteState(data: ComplementaryData): boolean {
  const numbers = [
    ...data.position,
    ...data.velocity,
    ...data.gyroBias,
    ...data.accelBias,
    ...data.orientation,
    data.baroBias,
  ];
  return numbers.every((value) => Number.isFinite(value));
}

function initialData(): ComplementaryData {
  return {
    initialized: false,
    orientation: QUAT_IDENTITY,
    gyroBias: [0, 0, 0],
    accelBias: [0, 0, 0],
    baroBias: 0,
    position: [0, 0, 0],
    velocity: [0, 0, 0],
    resetCount: 0,
  };
}

function initialize(data: ComplementaryData, raw: RawSensors): ComplementaryData {
  const a = normalize(raw.accel);
  let orientation: Quat = QUAT_IDENTITY;
  if (a !== null) {
    // Rotation taking the measured specific-force direction back onto body
    // +z: q must satisfy R(q)·a = z_world, so the axis is a × z (not z × a).
    const axis: Vec3 = cross(a, [0, 0, 1]);
    const angle = Math.acos(Math.min(1, Math.max(-1, a[2])));
    const tilt = Math.hypot(axis[0], axis[1], axis[2]) < 1e-9
      ? QUAT_IDENTITY
      : quatFromAxisAngle(axis, angle);
    const yaw = raw.magHeading ?? 0;
    orientation = quatMultiply(quatFromAxisAngle([0, 0, 1], yaw), tilt);
  }
  return {
    ...data,
    initialized: true,
    orientation: quatNormalize(orientation),
    position: [
      raw.gpsPosition?.[0] ?? 0,
      raw.gpsPosition?.[1] ?? 0,
      raw.baroAltitude,
    ],
    velocity: raw.gpsVelocity ? [...raw.gpsVelocity] : [0, 0, 0],
  };
}

export function createComplementaryState(): {
  readonly kind: "complementary";
  readonly data: ComplementaryData;
} {
  return { kind: "complementary", data: initialData() };
}

export function complementaryStep(
  state: { readonly kind: "complementary"; readonly data: ComplementaryData },
  params: ComplementaryParams,
  raw: RawSensors,
  dt: number,
): EstimatorStepResult {
  let data = state.data;
  if (!data.initialized || !finiteState(data)) {
    data = initialize({ ...initialData(), resetCount: data.resetCount }, raw);
    if (!finiteState(data)) {
      return {
        state: { kind: "complementary", data },
        measurement: {
          position: [0, 0, 0],
          velocity: [0, 0, 0],
          orientation: QUAT_IDENTITY,
          angularVelocity: [0, 0, 0],
        },
        diagnostics: diagnostic(data, null, null, null),
      };
    }
  }

  const accelMagnitude = Math.hypot(raw.accel[0], raw.accel[1], raw.accel[2]);
  const accelUsable = accelMagnitude >= 0.5 * 9.81 && accelMagnitude <= 2.0 * 9.81;
  const accelNoBias: Vec3 = [
    raw.accel[0] - data.accelBias[0],
    raw.accel[1] - data.accelBias[1],
    raw.accel[2] - data.accelBias[2],
  ];

  const omegaCorrected = [
    raw.gyro[0] - data.gyroBias[0],
    raw.gyro[1] - data.gyroBias[1],
    raw.gyro[2] - data.gyroBias[2],
  ] as [number, number, number];

  let gyroBias = data.gyroBias;
  let attitudeInnovationRad: number | null = null;
  if (accelUsable) {
    const a = normalize(accelNoBias);
    if (a !== null) {
      const upBody = quatRotateVector(quatConjugate(data.orientation), [0, 0, 1]);
      const error = cross(a, upBody);
      omegaCorrected[0] += params.accelKp * error[0];
      omegaCorrected[1] += params.accelKp * error[1];
      omegaCorrected[2] += params.accelKp * error[2];
      gyroBias = [
        clamp(data.gyroBias[0] - params.accelKi * error[0] * dt, params.maxGyroBias),
        clamp(data.gyroBias[1] - params.accelKi * error[1] * dt, params.maxGyroBias),
        clamp(data.gyroBias[2] - params.accelKi * error[2] * dt, params.maxGyroBias),
      ];
    }
  }
  if (raw.magHeading !== null) {
    const yaw = quatToEulerZYX(data.orientation)[2];
    const error = wrap(raw.magHeading - yaw);
    omegaCorrected[2] += params.magKp * error;
    attitudeInnovationRad = error;
  }

  const derivative = quatDerivative(data.orientation, [
    omegaCorrected[0],
    omegaCorrected[1],
    omegaCorrected[2],
  ]);
  const orientation = quatNormalize([
    data.orientation[0] + dt * derivative[0],
    data.orientation[1] + dt * derivative[1],
    data.orientation[2] + dt * derivative[2],
    data.orientation[3] + dt * derivative[3],
  ] as Quat);

  const accelWorld = quatRotateVector(orientation, accelNoBias);
  const acceleration: Vec3 = [
    accelWorld[0] + GRAVITY[0],
    accelWorld[1] + GRAVITY[1],
    accelWorld[2] + GRAVITY[2],
  ];
  let velocity = [
    data.velocity[0] + acceleration[0] * dt,
    data.velocity[1] + acceleration[1] * dt,
    data.velocity[2] + acceleration[2] * dt,
  ] as [number, number, number];
  let position = [
    data.position[0] + data.velocity[0] * dt + 0.5 * acceleration[0] * dt * dt,
    data.position[1] + data.velocity[1] * dt + 0.5 * acceleration[1] * dt * dt,
    data.position[2] + data.velocity[2] * dt + 0.5 * acceleration[2] * dt * dt,
  ] as [number, number, number];

  let baroBias = data.baroBias;
  let positionInnovation: Vec3 | null = null;
  let velocityInnovation: Vec3 | null = null;
  // GPS already provides 3-D position; applying the barometer on the same
  // step would double-count altitude and bias the vertical solution.
  if (raw.fresh.baro && !(raw.fresh.gps && raw.gpsPosition !== null)) {
    const innovation = raw.baroAltitude - baroBias - position[2];
    position[2] += params.baroKp * innovation;
    baroBias += 0.001 * innovation;
    if (positionInnovation === null) positionInnovation = [0, 0, innovation];
  }
  if (raw.fresh.gps && raw.gpsPosition !== null) {
    positionInnovation = [
      raw.gpsPosition[0] - position[0],
      raw.gpsPosition[1] - position[1],
      raw.gpsPosition[2] - position[2],
    ];
    position = [
      position[0] + params.gpsPositionKp * positionInnovation[0],
      position[1] + params.gpsPositionKp * positionInnovation[1],
      position[2] + params.gpsPositionKp * positionInnovation[2],
    ];
  }
  if (raw.fresh.gps && raw.gpsVelocity !== null) {
    velocityInnovation = [
      raw.gpsVelocity[0] - velocity[0],
      raw.gpsVelocity[1] - velocity[1],
      raw.gpsVelocity[2] - velocity[2],
    ];
    velocity = [
      velocity[0] + params.gpsVelocityKp * velocityInnovation[0],
      velocity[1] + params.gpsVelocityKp * velocityInnovation[1],
      velocity[2] + params.gpsVelocityKp * velocityInnovation[2],
    ];
  }

  data = {
    initialized: true,
    orientation,
    gyroBias,
    accelBias: data.accelBias,
    baroBias,
    position,
    velocity,
    resetCount: data.resetCount,
  };
  if (!finiteState(data) || Math.hypot(...position) > 1e6) {
    data = {
      ...initialize({ ...initialData(), resetCount: data.resetCount + 1 }, raw),
    };
  }

  return {
    state: { kind: "complementary", data },
    measurement: {
      position: data.position,
      velocity: data.velocity,
      orientation: data.orientation,
      angularVelocity: [
        raw.gyro[0] - data.gyroBias[0],
        raw.gyro[1] - data.gyroBias[1],
        raw.gyro[2] - data.gyroBias[2],
      ],
    },
    diagnostics: diagnostic(data, positionInnovation, velocityInnovation, attitudeInnovationRad),
  };
}

function wrap(value: number): number {
  const twoPi = 2 * Math.PI;
  let result = value % twoPi;
  if (result > Math.PI) result -= twoPi;
  if (result < -Math.PI) result += twoPi;
  return result;
}

function diagnostic(
  data: ComplementaryData,
  positionInnovation: Vec3 | null,
  velocityInnovation: Vec3 | null,
  attitudeInnovationRad: number | null,
): EstimatorDiagnostics {
  return {
    kind: "complementary",
    gyroBias: data.gyroBias,
    accelBias: data.accelBias,
    baroBias: data.baroBias,
    positionInnovation,
    velocityInnovation,
    attitudeInnovationRad,
    resetCount: data.resetCount,
    positionSigmaM: null,
  };
}
