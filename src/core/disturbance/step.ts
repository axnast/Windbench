/**
 * The single disturbance boundary used by the simulator.
 *
 * Everything here is pure data-in/data-out: the caller receives a corrupted
 * Measurement for the controller, a wind vector for the existing Environment,
 * and a *true* config for the plant. The nominal config and nominal controller
 * params are never returned, so the controller and mixer cannot see the
 * disturbed mass, COM, inertia or voltage ceiling.
 *
 * Step order (fixed and documented): wind OU, battery (from the previous
 * step's rotor speeds), discrete payload event, sensor noise. Wind and motor
 * commands are zero-order held across the RK4 stages of the core step.
 */

import type { Measurement } from "../control/types";
import type { MultirotorConfig } from "../multirotor/config";
import type { MultirotorState } from "../multirotor/dynamics";
import {
  initialRawSensorState,
  rawSensorStep,
  validateRawSensorParams,
} from "../sensing/rawSensors";
import {
  STILL_AIR,
  type Environment,
} from "../multirotor/dynamics";
import {
  applyBatteryVoltage,
  batteryStep,
  initialBatteryState,
  validateBatteryParams,
} from "./battery";
import { validateOnce } from "../validation";
import { noiseStep, initialSensorState, validateSensorParams } from "./noise";
import { applyPayload } from "./payload";
import { deriveDisturbanceSeeds } from "./seeds";
import type {
  DisturbanceDiagnostics,
  DisturbanceParams,
  DisturbanceState,
  DisturbanceStepResult,
} from "./types";
import {
  initialWindState,
  validateWindParams,
  windStep,
} from "./wind";

/** Motor kQ values are constant for an immutable config; avoid a map per step. */
const motorKqCache = new WeakMap<MultirotorConfig, readonly number[]>();

function motorKqOf(config: MultirotorConfig): readonly number[] {
  let values = motorKqCache.get(config);
  if (values === undefined) {
    values = config.motors.map((motor) => motor.kQ);
    motorKqCache.set(config, values);
  }
  return values;
}

export function validateDisturbanceParams(params: DisturbanceParams): void {
  if (!Number.isInteger(params.seed) || params.seed < 0 || params.seed > 0xffffffff) {
    throw new RangeError("seed must be a 32-bit unsigned integer");
  }
  validateWindParams(params.wind);
  validateSensorParams(params.sensors);
  validateBatteryParams(params.battery);
  if (params.payload !== null) {
    if (!Number.isFinite(params.payload.atTime) || params.payload.atTime < 0) {
      throw new RangeError("payload.atTime must be a finite non-negative number");
    }
  }
  if (params.rawSensors !== undefined) {
    validateRawSensorParams(params.rawSensors);
    if (params.rawSensors.enabled && params.sensors.enabled) {
      throw new RangeError(
        "rawSensors and legacy sensors are mutually exclusive; choose one sensing path",
      );
    }
  }
}

/** True only when at least one model can affect the flight. */
export function isDisturbanceActive(params: DisturbanceParams): boolean {
  // Turbulence is a wind sub-model: windStep ignores it when wind is disabled,
  // so it must not make the disturbance boundary look active on its own.
  return (
    params.wind.enabled ||
    params.sensors.enabled ||
    params.battery.enabled ||
    params.payload !== null ||
    params.rawSensors?.enabled === true
  );
}

/** Fresh disturbance memory; wind and sensors use distinct seeded streams. */
export function createDisturbanceState(
  params: DisturbanceParams,
): DisturbanceState {
  validateDisturbanceParams(params);
  const seeds = deriveDisturbanceSeeds(params.seed);
  return {
    wind: initialWindState(seeds.wind, [0, 0, 0], seeds.turbulence),
    sensors: initialSensorState(seeds.sensors),
    battery: initialBatteryState(params.battery),
    payloadApplied: false,
    time: 0,
    rawSensors: initialRawSensorState({
      imu: seeds.rawImu,
      baro: seeds.rawBaro,
      gps: seeds.rawGps,
      mag: seeds.rawMag,
    }),
  };
}

/**
 * Advance all disturbances by one core step. `multirotor` is the uncorrupted
 * plant state; its motor speeds are from the previous step, so the battery
 * model has an explicit one-step lag.
 */
export function disturbanceStep(
  state: DisturbanceState,
  params: DisturbanceParams,
  multirotor: MultirotorState,
  nominalConfig: MultirotorConfig,
  dt: number,
): DisturbanceStepResult {
  validateOnce(params, validateDisturbanceParams);
  const truth: Measurement = {
    position: multirotor.body.position,
    velocity: multirotor.body.velocity,
    orientation: multirotor.body.orientation,
    angularVelocity: multirotor.body.angularVelocity,
  };

  const wind = windStep(state.wind, params.wind, dt);
  const battery = batteryStep(
    state.battery,
    params.battery,
    multirotor.motorSpeeds,
    motorKqOf(nominalConfig),
    dt,
  );

  let trueConfig = nominalConfig;
  const event = params.payload;
  const payloadApplied =
    state.payloadApplied ||
    (event !== null && state.time >= event.atTime);
  // The event fires once, but the resulting config must be rebuilt on every
  // subsequent step until the flight is reset.
  if (event !== null && payloadApplied) {
    trueConfig = applyPayload(trueConfig, event.payload);
  }
  if (params.battery.enabled) {
    trueConfig = applyBatteryVoltage(trueConfig, battery.scale);
  }

  const sensors = noiseStep(state.sensors, params.sensors, truth, dt);
  const diagnostics: DisturbanceDiagnostics = {
    wind: wind.wind,
    voltage: battery.state.voltage,
    stateOfCharge: battery.state.stateOfCharge,
    openCircuitVoltage: battery.state.openCircuitVoltage,
    current: battery.state.current,
    power: battery.state.power,
    maxOmegaScale: battery.scale,
    payloadApplied,
    trueMass: trueConfig.mass,
  };
  const environment: Environment = params.wind.enabled
    ? { windVelocity: wind.wind }
    : STILL_AIR;

  const raw =
    params.rawSensors?.enabled === true
      ? rawSensorStep(
          state.rawSensors,
          params.rawSensors,
          multirotor,
          trueConfig,
          environment,
          dt,
        )
      : null;

  return {
    state: {
      wind: wind.state,
      sensors: sensors.state,
      battery: battery.state,
      payloadApplied,
      time: state.time + dt,
      rawSensors: raw?.state ?? state.rawSensors,
    },
    measurement: sensors.measurement,
    trueConfig,
    environment,
    diagnostics,
    rawSensors: raw?.sample ?? null,
  };
}
