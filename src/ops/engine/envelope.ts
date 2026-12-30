/**
 * Vehicle attitude envelope (postmortem F1). Pure, DOM-free, `src/core/`-free.
 *
 * Holding station in a steady horizontal wind `W` requires the thrust vector to
 * tilt by `theta` where the horizontal aerodynamic drag balances the horizontal
 * thrust component:
 *
 *     tan(theta) = (c1*W + c2*W^2) / (m*g)
 *
 * with `c1`/`c2` the horizontal linear/quadratic drag coefficients, `m` the
 * mass and `g` the gravity magnitude — all read from the committed plant, not
 * typed in by hand. This is the same closed form the v1.5 postmortem used to
 * show that a fixed 6 deg lock-tilt cap was unreachable at 9 m/s:
 *
 *     W = 4.54 m/s  ->  6.00 deg   (the largest wind a 6 deg cap can hold)
 *     W = 9.00 m/s  -> 14.74 deg   (the v1.5 calibrated gust)
 *
 * The lock gate is derived from this instead of an assumed constant, so the
 * criterion asks "is the vehicle tilted no more than this wind demands, plus a
 * small margin?" rather than "is it holding an attitude that is impossible?".
 *
 * Approximations, stated: drag is applied in the body frame by the core, while
 * the derivation above treats it as horizontal; at the tilts this envelope
 * covers (< 35 deg) the difference is second order. The drag is taken as the
 * larger of the two horizontal (x, y) coefficients, so a non-axis-aligned wind
 * is not under-estimated. Nothing here models gusts or vertical drag.
 */

import type { MultirotorConfig } from "../../core/multirotor/config";

export interface EnvelopeParams {
  /** Total mass (kg). */
  readonly massKg: number;
  /** Gravity magnitude (m/s^2). */
  readonly gravityMs2: number;
  /** Horizontal linear drag (N per m/s). */
  readonly linearDragNsPerM: number;
  /** Horizontal quadratic drag (N per (m/s)^2). */
  readonly quadraticDragNs2PerM2: number;
}

/** Horizontal aerodynamic drag force (N) at wind speed `windMs`. */
export function horizontalDragForceN(p: EnvelopeParams, windMs: number): number {
  const w = Math.abs(windMs);
  return p.linearDragNsPerM * w + p.quadraticDragNs2PerM2 * w * w;
}

/**
 * Steady tilt (rad) required to hold station in a steady horizontal wind.
 * Zero wind is level flight, so this is non-negative and monotone in `windMs`.
 */
export function envelopeTiltRad(p: EnvelopeParams, windMs: number): number {
  if (!Number.isFinite(windMs)) {
    throw new RangeError("windMs must be finite");
  }
  const weightN = p.massKg * p.gravityMs2;
  if (!(weightN > 0)) {
    throw new RangeError("mass * gravity must be positive");
  }
  return Math.atan(horizontalDragForceN(p, windMs) / weightN);
}

/**
 * Inverse of `envelopeTiltRad`: the wind speed at which the required steady
 * tilt reaches `tiltRad`. Monotone, so bisection is exact to `toleranceMs`.
 * Used for reporting ("this gate can hold up to N m/s") and tests.
 */
export function envelopeWindMsForTiltRad(
  p: EnvelopeParams,
  tiltRad: number,
  toleranceMs = 1e-9,
): number {
  if (!Number.isFinite(tiltRad) || tiltRad < 0) {
    throw new RangeError("tiltRad must be finite and non-negative");
  }
  let lo = 0;
  let hi = 1;
  while (envelopeTiltRad(p, hi) < tiltRad) {
    hi *= 2;
    if (hi > 1e6) return Number.POSITIVE_INFINITY;
  }
  while (hi - lo > toleranceMs) {
    const mid = 0.5 * (lo + hi);
    if (envelopeTiltRad(p, mid) < tiltRad) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

/**
 * Envelope parameters from the committed plant. The horizontal drag takes the
 * larger x/y coefficient of each axis pair (see the module note).
 */
export function envelopeParamsFromConfig(config: MultirotorConfig): EnvelopeParams {
  const gravityMs2 = Math.hypot(config.gravity[0], config.gravity[1], config.gravity[2]);
  const linear = config.drag.linear;
  const quadratic = config.drag.quadratic;
  return {
    massKg: config.mass,
    gravityMs2,
    linearDragNsPerM: Math.max(Math.abs(linear[0]), Math.abs(linear[1])),
    quadraticDragNs2PerM2: Math.max(Math.abs(quadratic[0]), Math.abs(quadratic[1])),
  };
}

/**
 * The lock tilt gate: the steady tilt this wind demands plus `marginRad`,
 * floored so calm air does not produce an unusably tight criterion.
 *
 * Returns radians. `windMs` must be the ops wind *estimate* (the FSM 1 s
 * low-pass), never the simulator's true wind.
 */
export function lockTiltGateRad(
  p: EnvelopeParams,
  windMs: number,
  marginRad: number,
  floorRad: number,
): number {
  return Math.max(floorRad, envelopeTiltRad(p, windMs) + marginRad);
}
