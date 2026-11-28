/**
 * Pure fixed-setpoint mission runner used by the airframe `simulate` CLI and
 * its tests. It uses the same `simulateStep` as the viewer and benchmark, so a
 * reported overshoot is the arithmetic a pilot would see in the viewer.
 */

import { defaultControllerParams, initialControllerState } from "../control/controller";
import type { ControllerParams, Setpoint } from "../control/types";
import { QUAT_IDENTITY } from "../math/quat";
import { vec3Dot, vec3Length, vec3Scale, vec3Sub, type Vec3 } from "../math/vec3";
import type { MultirotorConfig } from "../multirotor/config";
import type { MultirotorState } from "../multirotor/dynamics";
import { simulateStep } from "./loop";

export const MISSION_DT = 1e-3;

export interface MissionPhase {
  readonly name: string;
  readonly setpoint: Setpoint;
  readonly steps: number;
}

export interface MissionSample {
  readonly t: number;
  readonly phase: string;
  readonly setpoint: Vec3;
  readonly position: Vec3;
  readonly error: number;
}

export interface MissionPhaseResult {
  readonly name: string;
  readonly overshoot: number;
  readonly settlingTime: number;
  readonly finalError: number;
}

export interface MissionResult {
  readonly rows: readonly MissionSample[];
  readonly phases: readonly MissionPhaseResult[];
}

/**
 * Fly each phase in order from rest at the origin. Overshoot is measured along
 * the commanded direction after first entering a 0.1 m capture radius;
 * settling time is the last moment outside a 2 % (floor 0.05 m) error band.
 */
export function runMission(
  config: MultirotorConfig,
  params: ControllerParams = defaultControllerParams(config),
  phases: readonly MissionPhase[] = standardMission(),
): MissionResult {
  let state: MultirotorState = {
    body: {
      position: [0, 0, 0],
      velocity: [0, 0, 0],
      orientation: QUAT_IDENTITY,
      angularVelocity: [0, 0, 0],
    },
    motorSpeeds: config.motors.map(() => 0),
  };
  let controller = initialControllerState();
  const rows: MissionSample[] = [];
  const summaries: MissionPhaseResult[] = [];
  let stepCount = 0;

  for (const phase of phases) {
    const startPosition = state.body.position;
    const delta = vec3Sub(phase.setpoint.position, startPosition);
    const deltaLength = vec3Length(delta);
    const direction: Vec3 = deltaLength > 0 ? vec3Scale(delta, 1 / deltaLength) : [0, 0, 0];
    const band = Math.max(0.05, 0.02 * deltaLength);
    let reached = deltaLength === 0;
    let overshoot = 0;
    let lastOutside = 0;

    for (let index = 0; index < phase.steps; index++) {
      const stepped = simulateStep(
        {
          multirotor: state,
          controller,
          disturbance: null,
          disturbanceParams: null,
          diagnostics: null,
          trueConfig: config,
        },
        { config, params },
        phase.setpoint,
        MISSION_DT,
      );
      state = stepped.state;
      controller = stepped.controller;
      stepCount++;
      const error = vec3Length(vec3Sub(state.body.position, phase.setpoint.position));
      rows.push({
        t: stepCount * MISSION_DT,
        phase: phase.name,
        setpoint: phase.setpoint.position,
        position: state.body.position,
        error,
      });
      if (error < 0.1) reached = true;
      if (error > band) lastOutside = (index + 1) * MISSION_DT;
      if (reached && deltaLength > 0) {
        overshoot = Math.max(
          overshoot,
          vec3Dot(vec3Sub(state.body.position, phase.setpoint.position), direction),
        );
      }
    }
    summaries.push({
      name: phase.name,
      overshoot,
      settlingTime: lastOutside * MISSION_DT,
      finalError: vec3Length(vec3Sub(state.body.position, phase.setpoint.position)),
    });
  }
  return { rows, phases: summaries };
}

/** Take off to 5 m, then fly a 5 m +x step; 30 s per phase at 1 kHz. */
export function standardMission(): readonly MissionPhase[] {
  return [
    { name: "hover", setpoint: { position: [0, 0, 5], yaw: 0 }, steps: 30_000 },
    { name: "step5m", setpoint: { position: [5, 0, 5], yaw: 0 }, steps: 30_000 },
  ];
}
