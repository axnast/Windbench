/**
 * Plain-data types for the opt-in raw sensor chain.
 *
 * All sigmas are illustrative placeholders, not measured hardware specs.
 * Every random stream is explicit so a sequence of steps is reproducible.
 */

import type { PrngState } from "../disturbance/types";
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
