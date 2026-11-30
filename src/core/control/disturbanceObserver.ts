/**
 * Translational (acceleration) disturbance observer for v1.2.
 *
 * The accelerometer measures body specific force `f_b = (F_motor + F_drag)/m`,
 * so with the commanded thrust known the lumped world-frame disturbance is
 *
 *   a_meas  = R(q)·f_b + g
 *   a_cmd   = R(q)·(T_cmd/m_nom)·ẑ + g
 *   d       = a_meas - a_cmd
 *
 * `d` contains wind drag, thrust-model error and mass mismatch. A first-order
 * low-pass estimates it, the estimate is clamped, and the controller adds
 * `-d_hat` to the position-loop acceleration command. Disabled, this module
 * returns literal zero vectors and consumes no state.
 *
 * Pure and DOM-free; all memory is explicit in `ObserverState`.
 */

import { quatNormalize, quatRotateVector, type Quat } from "../math/quat";
import type { Vec3 } from "../math/vec3";
import type { ControllerParams, Measurement } from "./types";
import type { Wrench } from "../multirotor/mixer";

export interface ObserverParams {
  readonly enabled: boolean;
  /** Low-pass cutoff in Hz (protocol: 3). */
  readonly cutoffHz: number;
  /** Maximum magnitude of the estimated disturbance, m/s^2 (protocol: 8). */
  readonly maxAccel: number;
  readonly resetOnContact: boolean;
}

export interface ObserverState {
  readonly disturbance: Vec3;
  readonly initialised: boolean;
}

export interface ObserverStepResult {
  readonly state: ObserverState;
  /** Clamped -d_hat to add to the position-loop acceleration, m/s^2. */
  readonly feedforward: Vec3;
  readonly disturbance: Vec3;
}

export const DEFAULT_OBSERVER_PARAMS: ObserverParams = {
  enabled: true,
  cutoffHz: 3,
  maxAccel: 8,
  resetOnContact: true,
};

function assertFinite(name: string, value: number): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${name} must be a finite number`);
  }
}

export function validateObserverParams(params: ObserverParams): void {
  if (typeof params.enabled !== "boolean") {
    throw new RangeError("observer.enabled must be a boolean");
  }
  assertFinite("observer.cutoffHz", params.cutoffHz);
  assertFinite("observer.maxAccel", params.maxAccel);
  if (params.cutoffHz <= 0) throw new RangeError("observer.cutoffHz must be positive");
  if (params.maxAccel <= 0) throw new RangeError("observer.maxAccel must be positive");
  if (typeof params.resetOnContact !== "boolean") {
    throw new RangeError("observer.resetOnContact must be a boolean");
  }
}

export function initialObserverState(): ObserverState {
  return { disturbance: [0, 0, 0], initialised: false };
}

function clampVector(vector: Vec3, limit: number): Vec3 {
  const magnitude = Math.hypot(vector[0], vector[1], vector[2]);
  if (magnitude <= limit) return vector;
  if (magnitude === 0) return [0, 0, 0];
  const scale = limit / magnitude;
  return [vector[0] * scale, vector[1] * scale, vector[2] * scale];
}

/**
 * Advance the estimate by one controller step. `lastWrench` is the thrust the
 * mixer was asked to produce on the previous step; `measurement.specificForce`
 * must be supplied by the caller (truth or a bias-corrected IMU sample).
 */
export function observerStep(
  state: ObserverState,
  params: ObserverParams,
  measurement: Measurement,
  lastWrench: Wrench,
  nominal: ControllerParams,
  contact: boolean,
  dt: number,
): ObserverStepResult {
  if (!params.enabled) {
    return {
      state,
      feedforward: [0, 0, 0],
      disturbance: [0, 0, 0],
    };
  }
  validateObserverParams(params);
  assertFinite("dt", dt);
  if (dt <= 0) throw new RangeError("dt must be positive");
  if (measurement.specificForce === undefined) {
    throw new RangeError("observer requires measurement.specificForce");
  }

  const zero: ObserverStepResult = {
    state: initialObserverState(),
    feedforward: [0, 0, 0],
    disturbance: [0, 0, 0],
  };
  const hold: ObserverStepResult = {
    state,
    feedforward: [-state.disturbance[0], -state.disturbance[1], -state.disturbance[2]],
    disturbance: state.disturbance,
  };
  const thrust = lastWrench[0];
  if (contact && params.resetOnContact) return zero;
  if (contact || !Number.isFinite(thrust) || thrust <= 0) {
    return state.initialised ? hold : zero;
  }

  const q: Quat = quatNormalize(measurement.orientation);
  const forceWorld = quatRotateVector(q, measurement.specificForce);
  const acceleration = quatRotateVector(q, [0, 0, thrust / nominal.mass]);
  const measured: Vec3 = [
    forceWorld[0] + nominal.gravity[0],
    forceWorld[1] + nominal.gravity[1],
    forceWorld[2] + nominal.gravity[2],
  ];
  const commanded: Vec3 = [
    acceleration[0] + nominal.gravity[0],
    acceleration[1] + nominal.gravity[1],
    acceleration[2] + nominal.gravity[2],
  ];
  const raw: Vec3 = [
    measured[0] - commanded[0],
    measured[1] - commanded[1],
    measured[2] - commanded[2],
  ];

  const tau = 1 / (2 * Math.PI * params.cutoffHz);
  const alpha = dt / (tau + dt);
  const previous = state.initialised ? state.disturbance : raw;
  const filtered: Vec3 = [
    previous[0] + alpha * (raw[0] - previous[0]),
    previous[1] + alpha * (raw[1] - previous[1]),
    previous[2] + alpha * (raw[2] - previous[2]),
  ];
  const disturbance = clampVector(filtered, params.maxAccel);
  return {
    state: { disturbance, initialised: true },
    feedforward: [-disturbance[0], -disturbance[1], -disturbance[2]],
    disturbance,
  };
}
