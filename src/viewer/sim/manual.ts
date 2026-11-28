/** Pure manual-setpoint helper for velocity-style RC input. */

import type { Setpoint } from "../../core/control/types";
import type { Vec3 } from "../../core/math/vec3";
import type { RcCommand } from "../input/gamepad";

const LOOKAHEAD_SECONDS = 0.2;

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
  const position: Vec3 = [
    current.position[0] + command.velocity[0] * LOOKAHEAD_SECONDS,
    current.position[1] + command.velocity[1] * LOOKAHEAD_SECONDS,
    current.position[2] + command.velocity[2] * LOOKAHEAD_SECONDS,
  ];
  return {
    position,
    yaw: wrap(current.yaw + command.yawRate * dt),
    velocity: command.velocity,
  };
}
