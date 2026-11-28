/**
 * Plain-data types for the opt-in raw sensor chain.
 *
 * All sigmas are illustrative placeholders, not measured hardware specs.
 * Every random stream is explicit so a sequence of steps is reproducible.
 */

import type { Measurement } from "../control/types";
import type { PrngState } from "../disturbance/types";
import type { Quat } from "../math/quat";
import type { Vec3 } from "../math/vec3";

export interface RawSensorParams {
  readonly enabled: boolean;

  // IMU, every core step.
  readonly gyroWhiteSigma: number; // rad/s
  readonly gyroBiasWalkSigma: number; // rad/s/√s
  readonly accelWhiteSigma: number; // m/s²
  readonly accelBiasWalkSigma: number; // m/s²/√s

  // Barometer.
  readonly baroWhiteSigma: number; // m
  readonly baroBiasWalkSigma: number; // m/√s
  readonly baroRateHz: number;

  // GPS.
  readonly gpsPositionSigma: number; // m
  readonly gpsVelocitySigma: number; // m/s
  readonly gpsRateHz: number;

  // Magnetometer.
  readonly magWhiteSigmaRad: number;
  readonly magRateHz: number;
}

export const DEFAULT_RAW_SENSOR_PARAMS: RawSensorParams = {
  enabled: false,
  gyroWhiteSigma: 0.003,
  gyroBiasWalkSigma: 1e-5,
  accelWhiteSigma: 0.05,
  accelBiasWalkSigma: 1e-4,
  baroWhiteSigma: 0.3,
  baroBiasWalkSigma: 0.02,
  baroRateHz: 50,
  gpsPositionSigma: 0.5,
  gpsVelocitySigma: 0.1,
  gpsRateHz: 10,
  magWhiteSigmaRad: (0.5 * Math.PI) / 180,
  magRateHz: 50,
};

export interface RawSensors {
  readonly time: number;

  /** Body-frame angular velocity, rad/s. */
  readonly gyro: Vec3;
  /** Body-frame specific force (non-gravity), m/s². */
  readonly accel: Vec3;

  /** World +z, m. Latest held barometer sample. */
  readonly baroAltitude: number;
  /** World ENU, m. Null before the first fix. */
  readonly gpsPosition: Vec3 | null;
  readonly gpsVelocity: Vec3 | null;
  /** Yaw-like heading, rad, in [-π, π]. Null before the first sample. */
  readonly magHeading: number | null;

  /** True only on the step that produced a new low-rate sample. */
  readonly fresh: {
    readonly baro: boolean;
    readonly gps: boolean;
    readonly mag: boolean;
  };
}

export interface RawSensorState {
  readonly imu: PrngState;
  readonly baro: PrngState;
  readonly gps: PrngState;
  readonly mag: PrngState;

  readonly gyroBias: Vec3;
  readonly accelBias: Vec3;
  readonly baroBias: number;

  /** Steps since the last sample, in [0, interval). */
  readonly baroCounter: number;
  readonly gpsCounter: number;
  readonly magCounter: number;

  readonly lastBaro: number;
  readonly lastGpsPosition: Vec3 | null;
  readonly lastGpsVelocity: Vec3 | null;
  readonly lastMagHeading: number | null;
  readonly time: number;
}

export interface RawSensorSeeds {
  readonly imu: number;
  readonly baro: number;
  readonly gps: number;
  readonly mag: number;
}

// ---------------------------------------------------------------------------
// Estimators
// ---------------------------------------------------------------------------

export interface ComplementaryParams {
  readonly kind: "complementary";
  readonly accelKp: number;
  readonly accelKi: number;
  readonly magKp: number;
  readonly baroKp: number;
  readonly gpsPositionKp: number;
  readonly gpsVelocityKp: number;
  readonly maxGyroBias: number;
}

export interface EskfParams {
  readonly kind: "eskf";
  readonly gyroNoise: number;
  readonly accelNoise: number;
  readonly gyroBiasNoise: number;
  readonly accelBiasNoise: number;
  readonly baroNoise: number;
  readonly gpsPositionNoise: number;
  readonly gpsVelocityNoise: number;
  readonly magNoiseRad: number;
  readonly initialTiltSigma: number;
  readonly initialYawSigma: number;
}

export type EstimatorParams = ComplementaryParams | EskfParams;

export const COMPLEMENTARY_DEFAULTS: ComplementaryParams = {
  kind: "complementary",
  accelKp: 0.3,
  accelKi: 0.05,
  magKp: 0.4,
  baroKp: 0.05,
  gpsPositionKp: 0.35,
  gpsVelocityKp: 0.5,
  maxGyroBias: 0.2,
};

export const ESKF_DEFAULTS: EskfParams = {
  kind: "eskf",
  gyroNoise: 0.005,
  accelNoise: 0.08,
  gyroBiasNoise: 1e-4,
  accelBiasNoise: 1e-3,
  baroNoise: 0.3,
  gpsPositionNoise: 0.5,
  gpsVelocityNoise: 0.1,
  magNoiseRad: 0.01,
  initialTiltSigma: 0.05,
  initialYawSigma: 0.2,
};

export interface ComplementaryData {
  readonly initialized: boolean;
  readonly orientation: Quat;
  readonly gyroBias: Vec3;
  readonly accelBias: Vec3;
  readonly baroBias: number;
  readonly position: Vec3;
  readonly velocity: Vec3;
  readonly resetCount: number;
}

export interface EskfData {
  readonly initialized: boolean;
  readonly position: Vec3;
  readonly velocity: Vec3;
  readonly orientation: Quat;
  readonly gyroBias: Vec3;
  readonly accelBias: Vec3;
  readonly covariance: Float64Array;
  readonly resetCount: number;
}

export type ComplementaryState = {
  readonly kind: "complementary";
  readonly data: ComplementaryData;
};

export type EskfState = {
  readonly kind: "eskf";
  readonly data: EskfData;
};

export type EstimatorState = ComplementaryState | EskfState;

export interface EstimatorDiagnostics {
  readonly kind: "complementary" | "eskf";
  readonly gyroBias: Vec3;
  readonly accelBias: Vec3;
  readonly baroBias: number;
  readonly positionInnovation: Vec3 | null;
  readonly velocityInnovation: Vec3 | null;
  readonly attitudeInnovationRad: number | null;
  readonly resetCount: number;
  readonly positionSigmaM: number | null;
}

export interface EstimatorStepResult {
  readonly state: EstimatorState;
  readonly measurement: Measurement;
  readonly diagnostics: EstimatorDiagnostics;
}
