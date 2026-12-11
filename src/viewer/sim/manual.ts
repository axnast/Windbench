/** Pure manual-setpoint helper for velocity-style RC input. */

import type { Setpoint } from "../../core/control/types";
import type { Vec3 } from "../../core/math/vec3";
import type { RcCommand } from "../input/gamepad";

function wrap(value: number): number {
  const twoPi = 2 * Math.PI;
  let result = value % twoPi;
  if (result > Math.PI) result -= twoPi;
  if (result < -Math.PI) result += twoPi;
  return result;
}

export function manualSetpoint(
  current: Setpoint,
  command: RcCommand,
  dt: number,
): Setpoint {
  if (!Number.isFinite(dt) || dt <= 0) throw new RangeError("dt must be positive and finite");
  if (!command.active) return current;
  // Advance the reference at the commanded velocity. Scaling by dt (rather
  // than adding a fixed lookahead per call) keeps the setpoint speed equal to
  // the stick command whatever the caller's frame rate is.
  const position: Vec3 = [
    current.position[0] + command.velocity[0] * dt,
    current.position[1] + command.velocity[1] * dt,
    current.position[2] + command.velocity[2] * dt,
  ];
  return {
    position,
    yaw: wrap(current.yaw + command.yawRate * dt),
    velocity: command.velocity,
  };
}
