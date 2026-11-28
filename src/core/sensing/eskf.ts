/**
 * 15-state error-state Kalman filter.
 *
 * Nominal state: p(3), v(3), q(4), gyro bias(3), accel bias(3).
 * Error state: δp, δv, δθ, δbg, δba.
 *
 * Updates use the Joseph covariance form and symmetrise afterwards. The
 * magnetometer yaw update is a scalar small-angle approximation about body z;
 * it is documented as such and is valid below the controller's 30° tilt limit.
 */

import {
  identityN,
  matAddN,
  matMulN,
  matScaleN,
  solveN,
  symmetrizeN,
  transposeN,
} from "../math/matrixN";
import { quatFromAxisAngle, quatMultiply, quatNormalize, quatToEulerZYX, quatToRotationMatrix } from "../math/quat";
import type { Quat } from "../math/quat";
import type { Vec3 } from "../math/vec3";
import { ESKF_DEFAULTS } from "./types";
import type {
  EskfData,
  EskfParams,
  EstimatorDiagnostics,
  EstimatorStepResult,
  RawSensors,
} from "./types";

const N = 15;
const GRAVITY: Vec3 = [0, 0, -9.81];

function skew(v: Vec3): number[] {
  return [0, -v[2], v[1], v[2], 0, -v[0], -v[1], v[0], 0];
}

function wrap(value: number): number {
  const twoPi = 2 * Math.PI;
  let result = value % twoPi;
  if (result > Math.PI) result -= twoPi;
  if (result < -Math.PI) result += twoPi;
  return result;
}

function healthy(data: EskfData): boolean {
  const finite = [...data.position, ...data.velocity, ...data.gyroBias, ...data.accelBias, ...data.orientation]
    .every(Number.isFinite);
  if (!finite || data.covariance.length !== N * N) return false;
  let positionTrace = 0;
  for (let index = 0; index < N; index++) {
    const variance = data.covariance[index * N + index]!;
    if (!Number.isFinite(variance) || variance <= 0) return false;
    if (index < 3) positionTrace += variance;
  }
  return positionTrace <= 1e8;
}

function freshData(params: EskfParams, resetCount: number): EskfData {
  const p = params.gpsPositionNoise ** 2;
  const v = params.gpsVelocityNoise ** 2;
  const tilt = params.initialTiltSigma ** 2;
  const yaw = params.initialYawSigma ** 2;
  const bg = Math.max(1e-12, params.gyroBiasNoise ** 2);
  const ba = Math.max(1e-12, params.accelBiasNoise ** 2);
  const covariance = new Float64Array(N * N);
  for (let index = 0; index < N; index++) covariance[index * N + index] = 1;
  covariance[0] = p;
  covariance[1 * N + 1] = p;
  covariance[2 * N + 2] = p;
  covariance[3 * N + 3] = covariance[4 * N + 4] = covariance[5 * N + 5] = v;
  covariance[6 * N + 6] = covariance[7 * N + 7] = tilt;
  covariance[8 * N + 8] = yaw;
  covariance[9 * N + 9] = covariance[10 * N + 10] = covariance[11 * N + 11] = bg;
  covariance[12 * N + 12] = covariance[13 * N + 13] = covariance[14 * N + 14] = ba;
  return {
    initialized: false,
    position: [0, 0, 0],
    velocity: [0, 0, 0],
    orientation: [1, 0, 0, 0],
    gyroBias: [0, 0, 0],
    accelBias: [0, 0, 0],
    covariance,
    resetCount,
  };
}

function initialise(data: EskfData, raw: RawSensors): EskfData {
  const magnitude = Math.hypot(raw.accel[0], raw.accel[1], raw.accel[2]);
  const a: Vec3 = magnitude > 1e-6
    ? [raw.accel[0] / magnitude, raw.accel[1] / magnitude, raw.accel[2] / magnitude]
    : [0, 0, 1];
  const axis: Vec3 = [a[1], -a[0], 0];
  const axisLength = Math.hypot(axis[0], axis[1], axis[2]);
  const angle = Math.acos(Math.min(1, Math.max(-1, a[2])));
  const tilt = axisLength < 1e-9 ? [1, 0, 0, 0] as Quat : quatFromAxisAngle(axis, angle);
  const yaw = raw.magHeading ?? 0;
  return {
    ...data,
    initialized: true,
    orientation: quatNormalize(quatMultiply(quatFromAxisAngle([0, 0, 1], yaw), tilt)),
    position: [raw.gpsPosition?.[0] ?? 0, raw.gpsPosition?.[1] ?? 0, raw.baroAltitude],
    velocity: raw.gpsVelocity ? [...raw.gpsVelocity] : [0, 0, 0],
  };
}

export function createEskfState(): { readonly kind: "eskf"; readonly data: EskfData } {
  return { kind: "eskf", data: freshData(ESKF_DEFAULTS, 0) };
}

interface UpdateInput {
  readonly indices: readonly number[];
  readonly innovation: readonly number[];
  readonly noise: number;
}

function applyUpdate(
  data: EskfData,
  covariance: Float64Array,
  update: UpdateInput,
): { readonly data: EskfData; readonly covariance: Float64Array; readonly innovation: number[] } {
  const m = update.indices.length;
  const H = new Float64Array(N * N);
  for (let row = 0; row < m; row++) H[row * N + update.indices[row]!] = 1;
  const PHt = matMulN(covariance, transposeN(H, N), N);
  const Ssmall = new Float64Array(m * m);
  const R = new Float64Array(m * m);
  for (let row = 0; row < m; row++) {
    R[row * m + row] = update.noise ** 2;
    for (let col = 0; col < m; col++) {
      Ssmall[row * m + col] = PHt[update.indices[row]! * N + col]!;
    }
  }
  for (let index = 0; index < m; index++) {
    Ssmall[index * m + index] = Ssmall[index * m + index]! + R[index * m + index]!;
  }

  const PHtT = transposeN(PHt, N);
  const B = new Float64Array(m * N);
  for (let row = 0; row < m; row++) {
    for (let col = 0; col < N; col++) B[row * N + col] = PHtT[row * N + col]!;
  }
  const solved = solveN(Ssmall, B, m, N);
  const K = new Float64Array(N * m);
  for (let row = 0; row < N; row++) {
    for (let col = 0; col < m; col++) K[row * m + col] = solved[col * N + row]!;
  }

  const dx = new Float64Array(N);
  for (let row = 0; row < N; row++) {
    let sum = 0;
    for (let col = 0; col < m; col++) sum += K[row * m + col]! * (update.innovation[col] ?? 0);
    dx[row] = sum;
  }

  const KH = new Float64Array(N * N);
  for (let row = 0; row < N; row++) {
    for (let col = 0; col < m; col++) KH[row * N + update.indices[col]!] = K[row * m + col]!;
  }
  const minus = matAddN(identityN(N), matScaleN(KH, -1));
  const first = matMulN(matMulN(minus, covariance, N), transposeN(minus, N), N);
  const KR = new Float64Array(N * m);
  for (let row = 0; row < N; row++) {
    for (let col = 0; col < m; col++) {
      KR[row * m + col] = K[row * m + col]! * R[col * m + col]!;
    }
  }
  const Kt = new Float64Array(m * N);
  for (let row = 0; row < N; row++) {
    for (let col = 0; col < m; col++) Kt[col * N + row] = K[row * m + col]!;
  }
  const krkt = new Float64Array(N * N);
  for (let row = 0; row < N; row++) {
    for (let col = 0; col < N; col++) {
      let sum = 0;
      for (let k = 0; k < m; k++) sum += KR[row * m + k]! * Kt[k * N + col]!;
      krkt[row * N + col] = sum;
    }
  }

  const position: Vec3 = [
    data.position[0] + dx[0]!,
    data.position[1] + dx[1]!,
    data.position[2] + dx[2]!,
  ];
  const velocity: Vec3 = [
    data.velocity[0] + dx[3]!,
    data.velocity[1] + dx[4]!,
    data.velocity[2] + dx[5]!,
  ];
  const theta: Vec3 = [dx[6]!, dx[7]!, dx[8]!];
  const angle = Math.hypot(theta[0], theta[1], theta[2]);
  const deltaQ: Quat = angle < 1e-12
    ? [1, 0, 0, 0]
    : quatFromAxisAngle(theta, angle);
  const nextData: EskfData = {
    ...data,
    position,
    velocity,
    orientation: quatNormalize(quatMultiply(data.orientation, deltaQ)),
    gyroBias: [
      data.gyroBias[0] + dx[9]!,
      data.gyroBias[1] + dx[10]!,
      data.gyroBias[2] + dx[11]!,
    ],
    accelBias: [
      data.accelBias[0] + dx[12]!,
      data.accelBias[1] + dx[13]!,
      data.accelBias[2] + dx[14]!,
    ],
  };
  return {
    data: nextData,
    covariance: symmetrizeN(matAddN(first, krkt), N),
    innovation: [...update.innovation],
  };
}

export function eskfStep(
  state: { readonly kind: "eskf"; readonly data: EskfData },
  params: EskfParams,
  raw: RawSensors,
  dt: number,
): EstimatorStepResult {
  let data = state.data;
  if (!data.initialized || !healthy(data)) {
    data = initialise(freshData(params, data.resetCount + (data.initialized ? 1 : 0)), raw);
  }

  const accelNoBias: Vec3 = [
    raw.accel[0] - data.accelBias[0],
    raw.accel[1] - data.accelBias[1],
    raw.accel[2] - data.accelBias[2],
  ];
  const omegaNoBias: Vec3 = [
    raw.gyro[0] - data.gyroBias[0],
    raw.gyro[1] - data.gyroBias[1],
    raw.gyro[2] - data.gyroBias[2],
  ];
  const R = quatToRotationMatrix(data.orientation);
  const accelWorld: Vec3 = [
    R[0]! * accelNoBias[0] + R[1]! * accelNoBias[1] + R[2]! * accelNoBias[2],
    R[3]! * accelNoBias[0] + R[4]! * accelNoBias[1] + R[5]! * accelNoBias[2],
    R[6]! * accelNoBias[0] + R[7]! * accelNoBias[1] + R[8]! * accelNoBias[2],
  ];
  const a: Vec3 = [
    accelWorld[0] + GRAVITY[0],
    accelWorld[1] + GRAVITY[1],
    accelWorld[2] + GRAVITY[2],
  ];
  const position: Vec3 = [
    data.position[0] + data.velocity[0] * dt + 0.5 * a[0] * dt * dt,
    data.position[1] + data.velocity[1] * dt + 0.5 * a[1] * dt * dt,
    data.position[2] + data.velocity[2] * dt + 0.5 * a[2] * dt * dt,
  ];
  const velocity: Vec3 = [
    data.velocity[0] + a[0] * dt,
    data.velocity[1] + a[1] * dt,
    data.velocity[2] + a[2] * dt,
  ];
  const omegaQuat: Quat = quatFromAxisAngle(omegaNoBias, Math.hypot(...omegaNoBias) * dt);
  const orientation = quatNormalize(quatMultiply(data.orientation, omegaQuat));
  data = { ...data, position, velocity, orientation };

  // F = I + block derivatives.
  const F = identityN(N);
  for (let axis = 0; axis < 3; axis++) F[axis * N + 3 + axis] = dt;
  const S = skew(accelNoBias);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      let sum = 0;
      for (let k = 0; k < 3; k++) sum += R[row * 3 + k]! * S[k * 3 + col]!;
      F[(3 + row) * N + 6 + col] = -sum * dt;
      F[(3 + row) * N + 12 + col] = -R[row * 3 + col]! * dt;
    }
  }
  const W = skew(omegaNoBias);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      F[(6 + row) * N + 6 + col] =
        (row === col ? 1 : 0) - W[row * 3 + col]! * dt;
      F[(6 + row) * N + 9 + col] = row === col ? -dt : 0;
    }
  }
  const Q = new Float64Array(N * N);
  for (let axis = 0; axis < 3; axis++) {
    Q[(3 + axis) * N + 3 + axis] = params.accelNoise ** 2 * dt;
    Q[(6 + axis) * N + 6 + axis] = params.gyroNoise ** 2 * dt;
    Q[(9 + axis) * N + 9 + axis] = params.gyroBiasNoise ** 2 * dt;
    Q[(12 + axis) * N + 12 + axis] = params.accelBiasNoise ** 2 * dt;
    Q[axis * N + axis] = 1e-12 * dt;
  }
  const Ft = transposeN(F, N);
  let covariance = matAddN(matMulN(matMulN(F, data.covariance, N), Ft, N), Q);

  let positionInnovation: Vec3 | null = null;
  let velocityInnovation: Vec3 | null = null;
  let attitudeInnovationRad: number | null = null;

  if (raw.fresh.baro) {
    const innovation = raw.baroAltitude - position[2];
    const result = applyUpdate(data, covariance, { indices: [2], innovation: [innovation], noise: params.baroNoise });
    data = result.data;
    covariance = result.covariance;
    if (positionInnovation === null) positionInnovation = [0, 0, innovation];
  }
  if (raw.fresh.gps && raw.gpsPosition !== null) {
    const innovation: Vec3 = [
      raw.gpsPosition[0] - data.position[0],
      raw.gpsPosition[1] - data.position[1],
      raw.gpsPosition[2] - data.position[2],
    ];
    const result = applyUpdate(data, covariance, {
      indices: [0, 1, 2],
      innovation: [...innovation],
      noise: params.gpsPositionNoise,
    });
    data = result.data;
    covariance = result.covariance;
    positionInnovation = innovation;
  }
  if (raw.fresh.gps && raw.gpsVelocity !== null) {
    const innovation: Vec3 = [
      raw.gpsVelocity[0] - data.velocity[0],
      raw.gpsVelocity[1] - data.velocity[1],
      raw.gpsVelocity[2] - data.velocity[2],
    ];
    const result = applyUpdate(data, covariance, {
      indices: [3, 4, 5],
      innovation: [...innovation],
      noise: params.gpsVelocityNoise,
    });
    data = result.data;
    covariance = result.covariance;
    velocityInnovation = innovation;
  }
  if (raw.magHeading !== null && raw.fresh.mag) {
    const innovation = wrap(raw.magHeading - quatToEulerZYX(data.orientation)[2]);
    const result = applyUpdate(data, covariance, {
      indices: [8],
      innovation: [innovation],
      noise: params.magNoiseRad,
    });
    data = result.data;
    covariance = result.covariance;
    attitudeInnovationRad = innovation;
  }

  data = { ...data, covariance };
  let resetCount = data.resetCount;
  if (!healthy(data)) {
    data = { ...initialise(freshData(params, resetCount + 1), raw) };
    resetCount = data.resetCount;
    covariance = data.covariance;
  }

  const positionSigmaM = Math.sqrt(
    covariance[0]! + covariance[1 * N + 1]! + covariance[2 * N + 2]!,
  );
  const diagnostics: EstimatorDiagnostics = {
    kind: "eskf",
    gyroBias: data.gyroBias,
    accelBias: data.accelBias,
    baroBias: 0,
    positionInnovation,
    velocityInnovation,
    attitudeInnovationRad,
    resetCount,
    positionSigmaM: Number.isFinite(positionSigmaM) ? positionSigmaM : null,
  };
  return {
    state: { kind: "eskf", data },
    measurement: {
      position: data.position,
      velocity: data.velocity,
      orientation: data.orientation,
      angularVelocity: omegaNoBias,
    },
    diagnostics,
  };
}
