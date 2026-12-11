/**
 * Precomputed geometry and thrust limits for one airframe configuration.
 *
 * Everything here depends only on the config object: positions, spin, kQ/kT,
 * and the per-motor speed limits. Configs are immutable by contract, so a
 * battery voltage change or payload shift creates a fresh config (and thus a
 * fresh plan) rather than mutating one in place. Caching by identity is
 * therefore sound.
 */

import { validateOnce } from "../validation";
import { validateConfig, type MultirotorConfig } from "./config";
import { buildAllocationMatrix, buildMixerMatrix } from "./mixer";
import { motorThrust } from "./motors";

/** Per-motor thrust limits (N). */
export interface ThrustLimit {
  readonly min: number;
  readonly max: number;
}

export interface MixerPlan {
  /** 4 rows of N. */
  readonly allocation: readonly (readonly number[])[];
  /** N rows of 4. */
  readonly mixer: readonly (readonly number[])[];
  /** Per-motor thrust limits, in motor order. */
  readonly limits: readonly ThrustLimit[];
  /** Sum of the per-motor minimum thrusts (N). */
  readonly thrustMin: number;
  /** Sum of the per-motor maximum thrusts (N). */
  readonly thrustMax: number;
}

const plans = new WeakMap<MultirotorConfig, MixerPlan>();

/** Uncached builder; used by tests and by `mixerPlanFor` on a cache miss. */
export function buildMixerPlan(config: MultirotorConfig): MixerPlan {
  const limits: ThrustLimit[] = config.motors.map((motor) => ({
    min: motorThrust(motor.minOmega, motor),
    max: motorThrust(motor.maxOmega, motor),
  }));
  return {
    allocation: buildAllocationMatrix(config),
    mixer: buildMixerMatrix(config),
    limits,
    thrustMin: limits.reduce((sum, limit) => sum + limit.min, 0),
    thrustMax: limits.reduce((sum, limit) => sum + limit.max, 0),
  };
}

/** Cached geometry for an immutable config. */
export function mixerPlanFor(config: MultirotorConfig): MixerPlan {
  let plan = plans.get(config);
  if (plan === undefined) {
    validateOnce(config, validateConfig);
    plan = buildMixerPlan(config);
    plans.set(config, plan);
  }
  return plan;
}
