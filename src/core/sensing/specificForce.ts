/**
 * Body-frame specific force, i.e. what an ideal accelerometer measures.
 *
 * f_b = (F_motor_b + F_drag_b) / m_true
 *
 * Gravity is deliberately absent: the estimator adds it back when it maps
 * body acceleration into the world frame. Finite differences of velocity are
 * never used; they would add lag and differentiate noise.
 */

import {
  dragForceBody,
  motorWrench,
  type Environment,
  type MultirotorState,
} from "../multirotor/dynamics";
import type { MultirotorConfig } from "../multirotor/config";
import type { Vec3 } from "../math/vec3";

export function specificForceBody(
  multirotor: MultirotorState,
  config: MultirotorConfig,
  environment: Environment,
): Vec3 {
  const motor = motorWrench(multirotor, config).forceBody;
  const drag = dragForceBody(multirotor.body, config, environment);
  return [
    (motor[0] + drag[0]) / config.mass,
    (motor[1] + drag[1]) / config.mass,
    (motor[2] + drag[2]) / config.mass,
  ];
}
