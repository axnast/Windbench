/**
 * Pure, DOM-free fixed-step simulation runner for the viewer.
 *
 * All physics and control are delegated to src/core. The accumulator, mission
 * timeline, telemetry and trail are deterministic: identical inputs and frame
 * deltas produce identical states, independent of rendering.
 */

import {
  initialControllerState,
  type ControllerStepDetailedResult,
} from "../../core/control/controller";
import type {
  ControllerState,
  Measurement,
  Setpoint,
} from "../../core/control/types";
import { quatRotateVector, type Quat } from "../../core/math/quat";
import type {
  EstimatorDiagnostics,
  EstimatorState,
  RawSensors,
} from "../../core/sensing/types";
import { vec3Length, vec3Sub, type Vec3 } from "../../core/math/vec3";
import type { MultirotorConfig } from "../../core/multirotor/config";
import type { MultirotorState } from "../../core/multirotor/dynamics";
import {
  createDisturbanceState,
  isDisturbanceActive,
} from "../../core/disturbance/step";
import type {
  DisturbanceDiagnostics,
  DisturbanceParams,
  DisturbanceState,
} from "../../core/disturbance/types";
import { type MixResult } from "../../core/multirotor/mixer";
import {
  measurementOf,
  simulateStep,
  type SimulationPlant as CoreSimulationPlant,
} from "../../core/simulation/loop";
import {
  DEFAULT_MAX_STEPS_PER_FRAME,
  MAX_FRAME_SECONDS,
  SAMPLE_INTERVAL_STEPS,
  SIM_DT,
  SPEED_MAX,
  SPEED_MIN,
  TELEMETRY_CAPACITY,
  TRAIL_CAPACITY,
} from "./constants";
import {
  advanceMission,
  createMissionRuntime,
  missionInitialMultirotor,
  missionSetpoint,
  type Mission,
  type MissionId,
  type MissionRuntime,
} from "./mission";
import {
  createRingBuffer,
  ringClear,
  ringPush,
  type RingBufferState,
} from "./ringBuffer";
import { makeTelemetrySample, type TelemetrySample } from "./telemetry";

export type SimulationPlant = CoreSimulationPlant;
export { measurementOf };

export interface SimulationStats {
  readonly maxTiltRad: number;
  readonly maxPositionErrorM: number;
  readonly maxSpeedMps: number;
  /** Steps where the nominal mixer commanded above the plant's true ceiling. */
  readonly plantSaturationSteps: number;
  readonly saturationSteps: number;
  readonly contactSteps: number;
}

export interface SimulationState {
  readonly multirotor: MultirotorState;
  readonly controller: ControllerState;
  /** Disturbance memory, or null when every model is disabled. */
  readonly disturbance: DisturbanceState | null;
  readonly disturbanceParams: DisturbanceParams | null;
  readonly diagnostics: DisturbanceDiagnostics | null;
  /** Config actually used by the plant; the mixer/controller never see it. */
  readonly trueConfig: MultirotorConfig;
  readonly mission: MissionRuntime | null;
  /** Mission used by reset, even while in manual setpoint mode. */
  readonly homeMission: Mission;
  readonly setpoint: Setpoint;
  readonly stepCount: number;
  readonly simTime: number;
  readonly accumulator: number;
  readonly speed: number;
  readonly paused: boolean;
  readonly last: ControllerStepDetailedResult | null;
  readonly lastMix: MixResult | null;
  readonly contact: boolean;
  readonly stats: SimulationStats;
  readonly rawSensors: RawSensors | null;
  readonly estimator: EstimatorState | null;
  readonly estimatedMeasurement: Measurement | null;
  readonly estimatorDiagnostics: EstimatorDiagnostics | null;
  readonly telemetry: RingBufferState<TelemetrySample>;
  readonly trail: RingBufferState<Vec3>;
  readonly droppedSteps: number;
  readonly cappedLastFrame: boolean;
}

export interface AdvanceResult {
  readonly state: SimulationState;
  readonly stepsRun: number;
  readonly capped: boolean;
}

/** Tilt of body +z above the world horizontal plane, in radians. */
export function tiltAngleRad(orientation: Quat): number {
  const bodyZ = quatRotateVector(orientation, [0, 0, 1]);
  return Math.acos(Math.min(1, Math.max(-1, bodyZ[2])));
}

function zeroStats(): SimulationStats {
  return {
    maxTiltRad: 0,
    maxPositionErrorM: 0,
    maxSpeedMps: 0,
    plantSaturationSteps: 0,
    saturationSteps: 0,
    contactSteps: 0,
  };
}

/** Build a fresh simulation at the start of `mission`. */
export function createSimulation(
  plant: SimulationPlant,
  mission: Mission,
  trailCapacity: number = TRAIL_CAPACITY,
  disturbance: DisturbanceParams | null = null,
): SimulationState {
  const activeParams =
    disturbance !== null && isDisturbanceActive(disturbance) ? disturbance : null;
  const runtime = createMissionRuntime(mission);
  const multirotor = missionInitialMultirotor(plant.config, mission);
  const setpoint = missionSetpoint(runtime);
  const initialSample = makeTelemetrySample({
    t: 0,
    multirotor,
    setpoint,
    last: null,
  });
  return {
    multirotor,
    controller: initialControllerState(),
    disturbance: activeParams === null ? null : createDisturbanceState(activeParams),
    disturbanceParams: activeParams,
    diagnostics: null,
    trueConfig: plant.config,
    mission: runtime,
    homeMission: mission,
    setpoint,
    stepCount: 0,
    simTime: 0,
    accumulator: 0,
    speed: 1,
    paused: false,
    last: null,
    lastMix: null,
    contact: false,
    stats: zeroStats(),
    rawSensors: null,
    estimator: null,
    estimatedMeasurement: null,
    estimatorDiagnostics: null,
    telemetry: ringPush(
      createRingBuffer<TelemetrySample>(TELEMETRY_CAPACITY),
      initialSample,
    ),
    trail: ringPush(
      createRingBuffer<Vec3>(trailCapacity),
      multirotor.body.position,
    ),
    droppedSteps: 0,
    cappedLastFrame: false,
  };
}

/** Top-level-mutable view used only for an internal, caller-invisible draft. */
type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/**
 * Advance one 1 ms core step, mutating an internal draft. The draft is always
 * a shallow copy owned by `stepMany`, so no caller-visible state is mutated.
 */
function stepDraft(
  draft: Mutable<SimulationState>,
  plant: SimulationPlant,
): void {
  // All control/mixer/physics work lives in the shared core loop. The viewer
  // only owns the mission timeline, stats and telemetry ring buffers.
  const step = simulateStep(
    {
      multirotor: draft.multirotor,
      controller: draft.controller,
      disturbance: draft.disturbance,
      disturbanceParams: draft.disturbanceParams,
      diagnostics: draft.diagnostics,
      trueConfig: draft.trueConfig,
      ...(draft.estimator === null ? {} : { estimator: draft.estimator }),
    },
    plant,
    draft.setpoint,
    SIM_DT,
  );
  const command = step.last;
  const mixed = step.lastMix;
  const trueConfig = step.trueConfig;
  const nextMultirotor = step.state;
  const nextStepCount = draft.stepCount + 1;
  const nextRuntime =
    draft.mission === null ? null : advanceMission(draft.mission);
  const nextSetpoint =
    nextRuntime === null ? draft.setpoint : missionSetpoint(nextRuntime);

  const positionError = vec3Length(
    vec3Sub(nextMultirotor.body.position, draft.setpoint.position),
  );
  draft.stats = {
    maxTiltRad: Math.max(draft.stats.maxTiltRad, tiltAngleRad(nextMultirotor.body.orientation)),
    maxPositionErrorM: Math.max(draft.stats.maxPositionErrorM, positionError),
    maxSpeedMps: Math.max(draft.stats.maxSpeedMps, vec3Length(nextMultirotor.body.velocity)),
    plantSaturationSteps:
      draft.stats.plantSaturationSteps +
      (mixed.motorSpeeds.some((omega, index) =>
        omega > (trueConfig.motors[index]?.maxOmega ?? Infinity) + 1e-9,
      ) ? 1 : 0),
    saturationSteps: draft.stats.saturationSteps + (mixed.saturated ? 1 : 0),
    contactSteps: draft.stats.contactSteps + (step.ground?.contacted ? 1 : 0),
  };

  if (nextStepCount % SAMPLE_INTERVAL_STEPS === 0) {
    draft.telemetry = ringPush(
      draft.telemetry,
      makeTelemetrySample({
        t: nextStepCount * SIM_DT,
        multirotor: nextMultirotor,
        setpoint: nextSetpoint,
        last: command,
        measurement: step.disturbedMeasurement,
        rawSensors: step.rawSensors,
        estimatedMeasurement: step.estimatedMeasurement,
        diagnostics: step.estimatorDiagnostics,
        sensingMode: draft.disturbanceParams?.rawSensors?.enabled === true ? "raw" : "off",
      }),
    );
    draft.trail = ringPush(draft.trail, nextMultirotor.body.position);
  }

  draft.multirotor = nextMultirotor;
  // `step.controller` (not `command.state`) carries the core's ground-contact
  // observer reset.
  draft.controller = step.controller;
  draft.disturbance = step.disturbance;
  draft.diagnostics = step.diagnostics;
  draft.trueConfig = trueConfig;
  draft.mission = nextRuntime;
  draft.setpoint = nextSetpoint;
  draft.stepCount = nextStepCount;
  draft.simTime = nextStepCount * SIM_DT;
  draft.last = command;
  draft.lastMix = mixed;
  draft.contact = step.contact;
  draft.rawSensors = step.rawSensors;
  draft.estimator = step.estimator ?? draft.estimator;
  draft.estimatedMeasurement = step.estimatedMeasurement;
  draft.estimatorDiagnostics = step.estimatorDiagnostics;
  draft.cappedLastFrame = false;
}

/** Run `count` fixed steps on one draft and materialise the final state once. */
function stepMany(
  state: SimulationState,
  plant: SimulationPlant,
  count: number,
): SimulationState {
  const draft: Mutable<SimulationState> = { ...state };
  for (let step = 0; step < count; step++) stepDraft(draft, plant);
  return draft;
}

/** Advance exactly one 1 ms core step, ignoring the accumulator and pause. */
export function stepOnce(
  state: SimulationState,
  plant: SimulationPlant,
): SimulationState {
  return stepMany(state, plant, 1);
}

/**
 * Consume real elapsed time into fixed simulator steps. Excess accumulated
 * time beyond `maxStepsPerFrame` is dropped (not carried over), so a slow or
 * resumed tab cannot spiral.
 */
export function advanceSimulation(
  state: SimulationState,
  plant: SimulationPlant,
  realDeltaSeconds: number,
  maxStepsPerFrame: number = DEFAULT_MAX_STEPS_PER_FRAME,
): AdvanceResult {
  if (!Number.isFinite(realDeltaSeconds) || realDeltaSeconds < 0) {
    throw new RangeError("realDeltaSeconds must be a finite non-negative number");
  }
  if (!Number.isInteger(maxStepsPerFrame) || maxStepsPerFrame < 1) {
    throw new RangeError("maxStepsPerFrame must be a positive integer");
  }
  if (state.paused || realDeltaSeconds === 0) {
    return { state: { ...state, cappedLastFrame: false }, stepsRun: 0, capped: false };
  }

  const elapsed = Math.min(realDeltaSeconds, MAX_FRAME_SECONDS);
  let accumulator = state.accumulator + elapsed * state.speed;
  let stepsRun = 0;
  // The epsilon absorbs binary error so an exact 1 ms contribution is consumed.
  while (accumulator >= SIM_DT - 1e-12 && stepsRun < maxStepsPerFrame) {
    accumulator -= SIM_DT;
    stepsRun++;
  }

  let dropped = 0;
  if (accumulator >= SIM_DT) {
    while (accumulator >= SIM_DT) {
      accumulator -= SIM_DT;
      dropped++;
    }
  }
  // Absorb the last sub-epsilon remainder so the next frame starts clean.
  if (accumulator >= SIM_DT - 1e-12) {
    accumulator = 0;
    dropped++;
  }
  if (accumulator < 0) accumulator = 0;

  const advanced = stepsRun === 0 ? state : stepMany(state, plant, stepsRun);
  return {
    state: {
      ...advanced,
      accumulator,
      droppedSteps: state.droppedSteps + dropped,
      cappedLastFrame: dropped > 0,
    },
    stepsRun,
    capped: dropped > 0,
  };
}

/**
 * Apply a saved URL configuration to a fresh simulation. The caller creates
 * the simulation for the saved mission (or any mission when it is null). A
 * null mission restores manual mode and keeps the saved setpoint instead of
 * letting a mission timeline replace it after one step.
 */
export function applySavedViewerState(
  state: SimulationState,
  saved: {
    readonly mission: MissionId | null;
    readonly speed: number;
    readonly setpoint: Setpoint;
  },
): SimulationState {
  const speed = Math.min(SPEED_MAX, Math.max(SPEED_MIN, saved.speed));
  return saved.mission === null
    ? { ...state, speed, mission: null, setpoint: saved.setpoint }
    : { ...state, speed };
}

/** Replace the mission and restart at its initial state, unpaused. */
export function selectMission(
  state: SimulationState,
  plant: SimulationPlant,
  mission: Mission,
): SimulationState {
  const fresh = createSimulation(
    plant, mission, state.trail.capacity, state.disturbanceParams,
  );
  return { ...fresh, speed: state.speed, paused: false };
}

/** Restart the current (or last selected) mission, preserving pause and speed. */
export function resetSimulation(
  state: SimulationState,
  plant: SimulationPlant,
): SimulationState {
  const fresh = createSimulation(
    plant, state.homeMission, state.trail.capacity, state.disturbanceParams,
  );
  return { ...fresh, speed: state.speed, paused: state.paused };
}

/** Install (or clear) disturbance params without resetting the flight. */
export function withDisturbance(
  state: SimulationState,
  plant: SimulationPlant,
  params: DisturbanceParams | null,
): SimulationState {
  const active = params !== null && isDisturbanceActive(params) ? params : null;
  return {
    ...state,
    disturbanceParams: active,
    disturbance: active === null ? null : createDisturbanceState(active),
    diagnostics: null,
    trueConfig: plant.config,
    rawSensors: null,
    estimator: null,
    estimatedMeasurement: null,
    estimatorDiagnostics: null,
  };
}

/**
 * Install or remove a payload mid-flight. `params.payload.atTime` is 0, and the
 * existing disturbance clock is already past it, so the event fires on the next
 * step. Unlike `withDisturbance`, this preserves the wind/sensor streams, and
 * unlike a mission reset it preserves the flight state.
 */
export function installPayload(
  state: SimulationState,
  plant: SimulationPlant,
  params: DisturbanceParams | null,
): SimulationState {
  const active = params !== null && isDisturbanceActive(params) ? params : null;
  let disturbance: DisturbanceState | null = state.disturbance;
  if (active === null) {
    disturbance = null;
  } else if (disturbance === null) {
    disturbance = createDisturbanceState(active);
  } else {
    disturbance = {
      ...disturbance,
      payloadApplied: active.payload !== null && disturbance.payloadApplied,
    };
  }
  return {
    ...state,
    disturbanceParams: active,
    disturbance,
    diagnostics: null,
    trueConfig: plant.config,
  };
}

export function setPaused(state: SimulationState, paused: boolean): SimulationState {
  return { ...state, paused };
}

export function setSpeed(state: SimulationState, speed: number): SimulationState {
  if (!Number.isFinite(speed)) {
    throw new RangeError("speed must be a finite number");
  }
  return {
    ...state,
    speed: Math.min(SPEED_MAX, Math.max(SPEED_MIN, speed)),
  };
}

/** Switch to manual setpoint mode without resetting the flight. */
export function setManualSetpoint(
  state: SimulationState,
  setpoint: Setpoint,
): SimulationState {
  return { ...state, mission: null, setpoint };
}

/** Change trail capacity, clearing the old trail. */
export function withTrailCapacity(
  state: SimulationState,
  capacity: number,
): SimulationState {
  return { ...state, trail: ringClear(createRingBuffer<Vec3>(capacity)) };
}
