/**
 * Per-model PRNG streams derived from one scenario seed.
 *
 * Each model has its own stream so enabling or disabling one disturbance does
 * not shift the samples consumed by another. The offsets are distinct
 * splitmix32 constants and are applied to `seed + offset` through the same
 * splitmix32 finaliser used to seed xoshiro128**.
 */

/** Offset for the wind OU stream. */
export const WIND_SEED_OFFSET = 0x9e3779b9;
/** Offset for the sensor-noise stream. */
export const SENSOR_SEED_OFFSET = 0x85ebca6b;
/** Offset for the raw IMU stream. */
export const RAW_IMU_SEED_OFFSET = 0x27d4eb2f;
/** Offset for the raw barometer stream. */
export const RAW_BARO_SEED_OFFSET = 0x165667b1;
/** Offset for the raw GPS stream. */
export const RAW_GPS_SEED_OFFSET = 0xd3a2646c;
/** Offset for the raw magnetometer stream. */
export const RAW_MAG_SEED_OFFSET = 0xfd7046c5;
/** Offset for the v1.2 Dryden turbulence stream (appended, never reordered). */
export const TURBULENCE_SEED_OFFSET = 0xc2b2ae35;

function assertSeed(seed: number): void {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError("scenario seed must be a 32-bit unsigned integer");
  }
}

/** splitmix32 finaliser applied to `seed + offset` (modulo 2^32). */
export function deriveStreamSeed(scenarioSeed: number, offset: number): number {
  assertSeed(scenarioSeed);
  let z = (scenarioSeed + offset) >>> 0;
  z = Math.imul(z ^ (z >>> 16), 0x21f0aaad) >>> 0;
  z = Math.imul(z ^ (z >>> 15), 0x735a2d97) >>> 0;
  return (z ^ (z >>> 15)) >>> 0;
}

export interface DisturbanceSeeds {
  readonly wind: number;
  readonly sensors: number;
  readonly rawImu: number;
  readonly rawBaro: number;
  readonly rawGps: number;
  readonly rawMag: number;
  readonly turbulence: number;
}

export function deriveDisturbanceSeeds(scenarioSeed: number): DisturbanceSeeds {
  return {
    wind: deriveStreamSeed(scenarioSeed, WIND_SEED_OFFSET),
    sensors: deriveStreamSeed(scenarioSeed, SENSOR_SEED_OFFSET),
    rawImu: deriveStreamSeed(scenarioSeed, RAW_IMU_SEED_OFFSET),
    rawBaro: deriveStreamSeed(scenarioSeed, RAW_BARO_SEED_OFFSET),
    rawGps: deriveStreamSeed(scenarioSeed, RAW_GPS_SEED_OFFSET),
    rawMag: deriveStreamSeed(scenarioSeed, RAW_MAG_SEED_OFFSET),
    turbulence: deriveStreamSeed(scenarioSeed, TURBULENCE_SEED_OFFSET),
  };
}
