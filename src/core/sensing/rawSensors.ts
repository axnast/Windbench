/**
 * Deterministic raw sensor generation.
 *
 * Draw order per step, fixed for reproducibility:
 *   1. gyro bias walk (3), accel bias walk (3), gyro white (3), accel white (3)
 *   2. baro bias walk + white, only on a baro sample
 *   3. GPS position + velocity, only on a GPS sample
 *   4. magnetometer white, only on a mag sample
 *
 * Low-rate values are sample-and-held between samples; `fresh` tells the
 * estimator which values are new.
 */

import { createPrng, nextGaussian, nextGaussian3 } from "../disturbance/prng";
import type { PrngState } from "../disturbance/types";
import { validateOnce } from "../validation";
import { quatToEulerZYX } from "../math/quat";
import type { Vec3 } from "../math/vec3";
import {
  limitMotorSpeeds,
  type Environment,
  type MultirotorState,
} from "../multirotor/dynamics";
import type { MultirotorConfig } from "../multirotor/config";
import { specificForceBody } from "./specificForce";
import type {
  RawSensorParams,
  RawSensorSeeds,
  RawSensorState,
  RawSensors,
} from "./types";

function assertFinite(name: string, value: number): void {
  if (!Number.isFinite(value)) throw new RangeError(`${name} must be finite`);
}

export function validateRawSensorParams(params: RawSensorParams): void {
  if (typeof params.enabled !== "boolean") {
    throw new RangeError("rawSensors.enabled must be a boolean");
  }
  for (const name of [
    "gyroWhiteSigma",
    "gyroBiasWalkSigma",
    "accelWhiteSigma",
    "accelBiasWalkSigma",
    "baroWhiteSigma",
    "baroBiasWalkSigma",
    "gpsPositionSigma",
    "gpsVelocitySigma",
    "magWhiteSigmaRad",
  ] as const) {
    const value = params[name];
    assertFinite(`rawSensors.${name}`, value);
    if (value < 0) throw new RangeError(`rawSensors.${name} must be non-negative`);
  }
  for (const name of ["baroRateHz", "gpsRateHz", "magRateHz"] as const) {
    const value = params[name];
    assertFinite(`rawSensors.${name}`, value);
    if (value <= 0) throw new RangeError(`rawSensors.${name} must be positive`);
  }
}

export function initialRawSensorState(seeds: RawSensorSeeds): RawSensorState {
  return {
    imu: createPrng(seeds.imu),
    baro: createPrng(seeds.baro),
    gps: createPrng(seeds.gps),
    mag: createPrng(seeds.mag),
    gyroBias: [0, 0, 0],
    accelBias: [0, 0, 0],
    baroBias: 0,
    baroCounter: 0,
    gpsCounter: 0,
    magCounter: 0,
    lastBaro: 0,
    lastGpsPosition: null,
    lastGpsVelocity: null,
    lastMagHeading: null,
    time: 0,
  };
}

function intervalFor(rateHz: number, dt: number): number {
  // Sample-and-hold is exact only when the core step divides the sample
  // period; otherwise the realised rate would silently differ from rateHz.
  const interval = Math.round(1 / (rateHz * dt));
  if (interval < 1 || Math.abs(interval * dt * rateHz - 1) > 1e-9) {
    throw new RangeError(
      `sensor rate ${rateHz} Hz is not representable at dt=${dt} s; ` +
        `choose a dt that divides ${1 / rateHz} s`,
    );
  }
  return interval;
}

function wrap(value: number): number {
  const twoPi = 2 * Math.PI;
  let result = value % twoPi;
  if (result > Math.PI) result -= twoPi;
  if (result < -Math.PI) result += twoPi;
  return result;
}

function addScaledBias(
  bias: Vec3,
  draw: Vec3,
  coefficient: number,
): Vec3 {
  return [
    bias[0] + coefficient * draw[0],
    bias[1] + coefficient * draw[1],
    bias[2] + coefficient * draw[2],
  ];
}

export interface RawSensorStepResult {
  readonly state: RawSensorState;
  readonly sample: RawSensors;
}

/** Advance the raw sensor streams by one core step. */
export function rawSensorStep(
  state: RawSensorState,
  params: RawSensorParams,
  multirotor: MultirotorState,
  config: MultirotorConfig,
  environment: Environment,
  dt: number,
): RawSensorStepResult {
  validateOnce(params, validateRawSensorParams);
  assertFinite("dt", dt);
  if (dt <= 0) throw new RangeError("dt must be positive");
  if (!params.enabled) throw new RangeError("rawSensorStep requires enabled params");

  // IMU: bias walks then white noise, in a fixed order.
  const gyroBiasDraw = nextGaussian3(state.imu);
  const accelBiasDraw = nextGaussian3(gyroBiasDraw.state);
  const gyroWhite = nextGaussian3(accelBiasDraw.state);
  const accelWhite = nextGaussian3(gyroWhite.state);
  const sqrtDt = Math.sqrt(dt);
  const gyroBias = addScaledBias(
    state.gyroBias,
    gyroBiasDraw.values,
    params.gyroBiasWalkSigma * sqrtDt,
  );
  const accelBias = addScaledBias(
    state.accelBias,
    accelBiasDraw.values,
    params.accelBiasWalkSigma * sqrtDt,
  );

  const trueOmega = multirotor.body.angularVelocity;
  const force = specificForceBody(
    limitMotorSpeeds(multirotor, config),
    config,
    environment,
  );
  const gyro: Vec3 = [
    trueOmega[0] + gyroBias[0] + params.gyroWhiteSigma * gyroWhite.values[0],
    trueOmega[1] + gyroBias[1] + params.gyroWhiteSigma * gyroWhite.values[1],
    trueOmega[2] + gyroBias[2] + params.gyroWhiteSigma * gyroWhite.values[2],
  ];
  const accel: Vec3 = [
    force[0] + accelBias[0] + params.accelWhiteSigma * accelWhite.values[0],
    force[1] + accelBias[1] + params.accelWhiteSigma * accelWhite.values[1],
    force[2] + accelBias[2] + params.accelWhiteSigma * accelWhite.values[2],
  ];

  const baroInterval = intervalFor(params.baroRateHz, dt);
  const gpsInterval = intervalFor(params.gpsRateHz, dt);
  const magInterval = intervalFor(params.magRateHz, dt);

  let baroPrng: PrngState = state.baro;
  let baroCounter = state.baroCounter + 1;
  let baroBias = state.baroBias;
  let lastBaro = state.lastBaro;
  let freshBaro = false;
  // Produce a sample on the very first step so estimators can initialise.
  if (baroCounter >= baroInterval || state.time === 0) {
    const biasDraw = nextGaussian(baroPrng);
    const whiteDraw = nextGaussian(biasDraw.state);
    baroPrng = whiteDraw.state;
    baroBias += params.baroBiasWalkSigma * Math.sqrt(baroCounter * dt) * biasDraw.value;
    lastBaro = multirotor.body.position[2] + baroBias + params.baroWhiteSigma * whiteDraw.value;
    baroCounter = 0;
    freshBaro = true;
  }

  let gpsPrng: PrngState = state.gps;
  let gpsCounter = state.gpsCounter + 1;
  let lastGpsPosition = state.lastGpsPosition;
  let lastGpsVelocity = state.lastGpsVelocity;
  let freshGps = false;
  if (gpsCounter >= gpsInterval || state.time === 0) {
    const positionDraw = nextGaussian3(gpsPrng);
    const velocityDraw = nextGaussian3(positionDraw.state);
    gpsPrng = velocityDraw.state;
    const p = multirotor.body.position;
    const v = multirotor.body.velocity;
    lastGpsPosition = [
      p[0] + params.gpsPositionSigma * positionDraw.values[0],
      p[1] + params.gpsPositionSigma * positionDraw.values[1],
      p[2] + params.gpsPositionSigma * positionDraw.values[2],
    ];
    lastGpsVelocity = [
      v[0] + params.gpsVelocitySigma * velocityDraw.values[0],
      v[1] + params.gpsVelocitySigma * velocityDraw.values[1],
      v[2] + params.gpsVelocitySigma * velocityDraw.values[2],
    ];
    gpsCounter = 0;
    freshGps = true;
  }

  let magPrng: PrngState = state.mag;
  let magCounter = state.magCounter + 1;
  let lastMagHeading = state.lastMagHeading;
  let freshMag = false;
  if (magCounter >= magInterval || state.time === 0) {
    const draw = nextGaussian(magPrng);
    magPrng = draw.state;
    lastMagHeading = wrap(quatToEulerZYX(multirotor.body.orientation)[2] + params.magWhiteSigmaRad * draw.value);
    magCounter = 0;
    freshMag = true;
  }

  const time = state.time + dt;
  return {
    state: {
      imu: accelWhite.state,
      baro: baroPrng,
      gps: gpsPrng,
      mag: magPrng,
      gyroBias,
      accelBias,
      baroBias,
      baroCounter,
      gpsCounter,
      magCounter,
      lastBaro,
      lastGpsPosition,
      lastGpsVelocity,
      lastMagHeading,
      time,
    },
    sample: {
      time,
      gyro,
      accel,
      baroAltitude: lastBaro,
      gpsPosition: lastGpsPosition,
      gpsVelocity: lastGpsVelocity,
      magHeading: lastMagHeading,
      fresh: { baro: freshBaro, gps: freshGps, mag: freshMag },
    },
  };
}
