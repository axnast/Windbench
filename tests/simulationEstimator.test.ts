import { describe, expect, it } from "vitest";

import {
  defaultControllerParams,
  initialControllerState,
} from "../src/core/control/controller";
import { disturbanceParamsFor } from "../src/core/disturbance/scenario";
import { createDisturbanceState } from "../src/core/disturbance/step";
import { makeHex } from "../src/core/multirotor/config";
import { COMPLEMENTARY_DEFAULTS, DEFAULT_RAW_SENSOR_PARAMS } from "../src/core/sensing/types";
import { simulateStep, type CoreState } from "../src/core/simulation/loop";

function makeCore(raw: boolean) {
  const config = makeHex();
  const hover = Math.sqrt(
    (config.mass * 9.81) / (config.motors.length * config.motors[0]!.kT),
  );
  const params = disturbanceParamsFor("moderate", 1, {
    sensors: !raw,
    ...(raw ? { rawSensors: { ...DEFAULT_RAW_SENSOR_PARAMS, enabled: true } } : {}),
  });
  return {
    params,
    plant: {
      config,
      params: defaultControllerParams(config),
      ...(raw ? { estimator: COMPLEMENTARY_DEFAULTS } : {}),
    },
    makeState: () => ({
      multirotor: {
        body: {
          position: [0, 0, 5] as [number, number, number],
          velocity: [0, 0, 0] as [number, number, number],
          orientation: [1, 0, 0, 0] as [number, number, number, number],
          angularVelocity: [0, 0, 0] as [number, number, number],
        },
        motorSpeeds: config.motors.map(() => hover),
      },
      controller: initialControllerState(),
      disturbance: createDisturbanceState(params),
      disturbanceParams: params,
      diagnostics: null,
      trueConfig: config,
    }),
  };
}

const setpoint = { position: [0, 0, 5] as [number, number, number], yaw: 0 };

describe("simulation estimator routing", () => {
  it("requires raw sensors when an estimator is installed", () => {
    const { plant, makeState } = makeCore(false);
    const withEstimator = { ...plant, estimator: COMPLEMENTARY_DEFAULTS };
    expect(() => simulateStep(makeState(), withEstimator, setpoint, 0.001)).toThrow(RangeError);
  });

  it("uses the estimated measurement when enabled", () => {
    const { plant, makeState } = makeCore(true);
    const result = simulateStep(makeState(), plant, setpoint, 0.001);
    expect(result.estimatedMeasurement).not.toBeNull();
    expect(result.estimatorDiagnostics).not.toBeNull();
    expect(result.controllerMeasurement).toBe(result.estimatedMeasurement);
    expect(result.rawSensors).not.toBeNull();
  });

  it("carries estimator state across steps", () => {
    const { plant, makeState } = makeCore(true);
    let state: CoreState = makeState();
    for (let step = 0; step < 10; step++) {
      const result = simulateStep(state, plant, setpoint, 0.001);
      state = {
        ...state,
        multirotor: result.state,
        controller: result.controller,
        ...(result.estimator === undefined ? {} : { estimator: result.estimator }),
      };
    }
    expect(state.estimator).toBeDefined();
    expect(state.estimator!.kind).toBe("complementary");
  });

  it("is deterministic with the estimator enabled", () => {
    const { plant, makeState } = makeCore(true);
    const a = simulateStep(makeState(), plant, setpoint, 0.001);
    const b = simulateStep(makeState(), plant, setpoint, 0.001);
    expect(Object.is(a.controllerMeasurement.position[0], b.controllerMeasurement.position[0])).toBe(true);
    expect(a.estimatorDiagnostics!.resetCount).toBe(b.estimatorDiagnostics!.resetCount);
  });

  it("leaves the legacy path byte-identical", () => {
    const { plant, makeState } = makeCore(false);
    const result = simulateStep(makeState(), plant, setpoint, 0.001);
    expect(result.estimatedMeasurement).toBeNull();
    expect(result.estimatorDiagnostics).toBeNull();
    expect(result.controllerMeasurement).toBe(result.disturbedMeasurement);
  });
});
