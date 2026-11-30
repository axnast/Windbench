/**
 * Disturbed-path regression digest for W1.
 *
 * Scenario: hex with ground plane, default gains, moderate wind, seed 7,
 * legacy sensor noise, realistic battery from 100% SoC, a 0.15 kg payload
 * dropped at t = 10 s. 20,000 steps (20 s), sampled every 20 steps.
 *
 * Captured at v1.0.0 before any W1 change. Never regenerate on failure.
 */

import { createHash } from "node:crypto";

import {
  defaultControllerParams,
  initialControllerState,
  type ControllerStepDetailedResult,
} from "../../src/core/control/controller";
import type {
  ControllerParams,
  ControllerState,
  Measurement,
  Setpoint,
} from "../../src/core/control/types";
import { REALISTIC_PACK } from "../../src/core/disturbance/battery";
import { disturbanceParamsFor } from "../../src/core/disturbance/scenario";
import { createDisturbanceState } from "../../src/core/disturbance/step";
import type {
  DisturbanceDiagnostics,
  DisturbanceParams,
  DisturbanceState,
} from "../../src/core/disturbance/types";
import { makeHex } from "../../src/core/multirotor/config";
import type { MultirotorConfig } from "../../src/core/multirotor/config";
import type {
  Environment,
  MultirotorState,
} from "../../src/core/multirotor/dynamics";
import type { MixResult } from "../../src/core/multirotor/mixer";
import {
  simulateStep,
  type CoreState,
  type StepResult,
} from "../../src/core/simulation/loop";

export const HOT_LOOP_STEPS = 20_000;
export const HOT_LOOP_SAMPLE_STEPS = 20;
export const HOT_LOOP_SEED = 7;
export const FROZEN_DISTURBED_DIGEST =
  "bfdd95ea4b92040d7394dc6b21da1ffbd2fc8995e824d7dd57c874fc02accd9f";

const DT = 0.001;

export function hotLoopParams(): DisturbanceParams {
  return disturbanceParamsFor("moderate", HOT_LOOP_SEED, {
    sensors: true,
    battery: true,
    pack: REALISTIC_PACK,
    stateOfCharge: 1,
    payload: {
      atTime: 10,
      payload: { mass: 0.15, position: [0, 0, 0] },
    },
  });
}

export function hotLoopInitialState(
  config: MultirotorConfig,
  params: DisturbanceParams,
): CoreState {
  const hover = Math.sqrt(
    (config.mass * 9.81) / (config.motors.length * config.motors[0]!.kT),
  );
  const multirotor: MultirotorState = {
    body: {
      position: [0, 0, 5],
      velocity: [0, 0, 0],
      orientation: [1, 0, 0, 0],
      angularVelocity: [0, 0, 0],
    },
    motorSpeeds: config.motors.map(() => hover),
  };
  return {
    multirotor,
    controller: initialControllerState(),
    disturbance: createDisturbanceState(params),
    disturbanceParams: params,
    diagnostics: null,
    trueConfig: config,
  };
}

/** Same hand-off used by `rollout` in src/core/tuning/cost.ts. */
export function carryHotLoop(state: CoreState, result: StepResult): CoreState {
  return {
    ...state,
    multirotor: result.state,
    controller: result.controller,
    disturbance: result.disturbance,
    diagnostics: result.diagnostics,
    trueConfig: result.trueConfig,
    ...(result.measurementHistory === undefined
      ? {}
      : { measurementHistory: result.measurementHistory }),
  };
}

/**
 * Optional arguments exist only so the v1.2 byte-identity gate can prove that
 * explicitly disabled future fields are inert. Omitting them is the original
 * v1.0.0 trace and produces the frozen digest unchanged.
 */
export function digestHotLoop(
  params: DisturbanceParams = hotLoopParams(),
  controllerParams?: ControllerParams,
): string {
  const config = makeHex({ groundPlane: true });
  const plant = { config, params: controllerParams ?? defaultControllerParams(config) };
  const setpoint: Setpoint = { position: [0, 0, 5], yaw: 0 };
  let state = hotLoopInitialState(config, params);
  const hash = createHash("sha256");
  let samples = 0;

  const push = (value: number): void => {
    const buffer = Buffer.allocUnsafe(8);
    buffer.writeDoubleLE(value);
    hash.update(buffer);
  };
  const vec3 = (values: readonly number[]): void => {
    push(values.length);
    for (const value of values) push(value);
  };
  const measurement = (m: Measurement): void => {
    vec3(m.position);
    vec3(m.velocity);
    vec3(m.orientation);
    vec3(m.angularVelocity);
  };

  for (let step = 0; step < HOT_LOOP_STEPS; step++) {
    const result = simulateStep(state, plant, setpoint, DT);
    state = carryHotLoop(state, result);
    if ((step + 1) % HOT_LOOP_SAMPLE_STEPS !== 0) continue;
    samples++;

    push((step + 1) * DT);
    vec3(result.state.body.position);
    vec3(result.state.body.velocity);
    vec3(result.state.body.orientation);
    vec3(result.state.body.angularVelocity);
    vec3(result.state.motorSpeeds);
    for (const axis of result.controller.position) push(axis.integral);
    for (const axis of result.controller.rate) push(axis.integral);
    push(result.last.wrench[0]);
    push(result.last.wrench[1]);
    push(result.last.wrench[2]);
    push(result.last.wrench[3]);
    measurement(result.controllerMeasurement);
    const diagnostics: DisturbanceDiagnostics | null = result.diagnostics;
    vec3(diagnostics?.wind ?? [0, 0, 0]);
    push(diagnostics?.voltage ?? 0);
    push(diagnostics?.current ?? 0);
    push(diagnostics?.stateOfCharge ?? 0);
    push(diagnostics?.maxOmegaScale ?? 0);
    push(diagnostics?.payloadApplied === true ? 1 : 0);
    push(diagnostics?.trueMass ?? 0);
  }

  if (samples !== HOT_LOOP_STEPS / HOT_LOOP_SAMPLE_STEPS) {
    throw new Error(`expected 1000 samples, got ${samples}`);
  }
  return hash.digest("hex");
}

/** Unused type anchors, kept so the helper compiles under strict mode. */
export type HotLoopAnchors = {
  controller: ControllerState;
  disturbance: DisturbanceState;
  environment: Environment;
  mix: MixResult;
  command: ControllerStepDetailedResult;
};
