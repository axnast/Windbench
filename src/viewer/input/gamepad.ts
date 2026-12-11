/** Pure Gamepad-API mapping. No `navigator` access here. */

import type { Vec3 } from "../../core/math/vec3";

export interface GamepadSnapshot {
  readonly connected: boolean;
  readonly id: string;
  readonly axes: readonly number[];
  readonly buttons: readonly boolean[];
}

export interface RcMapping {
  readonly rollAxis: number;
  readonly pitchAxis: number;
  readonly throttleAxis: number;
  readonly yawAxis: number;
  readonly invertRoll: boolean;
  readonly invertPitch: boolean;
  readonly invertThrottle: boolean;
  readonly invertYaw: boolean;
  readonly deadband: number;
  readonly expo: number;
  readonly maxHorizontalSpeed: number;
  readonly maxVerticalSpeed: number;
  readonly maxYawRate: number;
}

export interface RcCommand {
  readonly active: boolean;
  readonly velocity: Vec3;
  readonly yawRate: number;
  readonly raw: readonly number[];
}

export const DEFAULT_RC_MAPPING: RcMapping = {
  rollAxis: 0,
  pitchAxis: 1,
  throttleAxis: 3,
  yawAxis: 2,
  invertRoll: false,
  invertPitch: false,
  invertThrottle: false,
  invertYaw: false,
  deadband: 0.05,
  expo: 1.5,
  maxHorizontalSpeed: 3,
  maxVerticalSpeed: 2,
  maxYawRate: 1.2,
};

function neutral(snapshot: GamepadSnapshot): RcCommand {
  return {
    active: false,
    velocity: [0, 0, 0],
    yawRate: 0,
    raw: snapshot.axes,
  };
}

function shape(value: number, mapping: RcMapping): number {
  const sign = value < 0 ? -1 : 1;
  const reduced = Math.max(0, (Math.abs(value) - mapping.deadband) / (1 - mapping.deadband));
  return sign * reduced ** mapping.expo;
}

/** Status line text for a gamepad connection change. */
export function gamepadStatusMessage(connected: boolean): string {
  return connected ? "Gamepad connected" : "Gamepad disconnected";
}

export function mapGamepad(snapshot: GamepadSnapshot, mapping: RcMapping): RcCommand {
  if (!snapshot.connected) return neutral(snapshot);
  const indices = [mapping.rollAxis, mapping.pitchAxis, mapping.throttleAxis, mapping.yawAxis];
  if (indices.some((index) => index < 0 || index >= snapshot.axes.length)) return neutral(snapshot);
  const values = indices.map((index) => snapshot.axes[index]!);
  if (values.some((value) => !Number.isFinite(value))) return neutral(snapshot);

  const roll = shape(values[0]!, mapping) * (mapping.invertRoll ? -1 : 1);
  const pitch = shape(values[1]!, mapping) * (mapping.invertPitch ? -1 : 1);
  const throttle = shape(values[2]!, mapping) * (mapping.invertThrottle ? -1 : 1);
  const yaw = shape(values[3]!, mapping) * (mapping.invertYaw ? -1 : 1);

  return {
    active: true,
    velocity: [
      pitch * mapping.maxHorizontalSpeed,
      roll * mapping.maxHorizontalSpeed,
      throttle * mapping.maxVerticalSpeed,
    ],
    yawRate: yaw * mapping.maxYawRate,
    raw: snapshot.axes,
  };
}
