/**
 * Precomputed mixer geometry for one airframe configuration.
 *
 * Geometry depends only on motor count, positions, spin and kQ/kT. It does not
 * depend on minOmega/maxOmega, so a battery voltage change (which creates a
 * new config object with different limits) does not change the geometry.
 * Thrust limits are always computed from the live config by `mixDetailed`.
 *
 * Cached by config identity. Configs are immutable by contract; the battery
 * and payload models create fresh objects rather than mutating one in place.
 */

import { validateOnce } from "../validation";
import { validateConfig, type MultirotorConfig } from "./config";
import { buildAllocationMatrix, buildMixerMatrix } from "./mixer";

export interface MixerPlan {
  /** 4 rows of N. */
  readonly allocation: readonly (readonly number[])[];
  /** N rows of 4. */
  readonly mixer: readonly (readonly number[])[];
}

const plans = new WeakMap<MultirotorConfig, MixerPlan>();

/** Uncached builder; used by tests and by `mixerPlanFor` on a cache miss. */
export function buildMixerPlan(config: MultirotorConfig): MixerPlan {
  return {
    allocation: buildAllocationMatrix(config),
    mixer: buildMixerMatrix(config),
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
