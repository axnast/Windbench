import { describe, expect, it } from "vitest";

import { defaultControllerParams, initialControllerState } from "../src/core/control/controller";
import { DEFAULT_OBSERVER_PARAMS } from "../src/core/control/disturbanceObserver";
import { disturbanceParamsFor } from "../src/core/disturbance/scenario";
import { createDisturbanceState } from "../src/core/disturbance/step";
import type { DisturbanceParams } from "../src/core/disturbance/types";
import { QUAT_IDENTITY } from "../src/core/math/quat";
import {
  hoverMotorSpeeds,
  makeHex,
} from "../src/core/multirotor/config";
import { simulateStep, type CoreState } from "../src/core/simulation/loop";

/** Constant 5 m/s wind, no sensors: the observer sees exact specific force. */
function constantWindParams(): DisturbanceParams {
  const base = disturbanceParamsFor("calm", 1);
  return {
    ...base,
    wind: {
      ...base.wind,
      enabled: true,
      mean: [5, 0, 0],
      gustSigma: [0, 0, 0],
      cosineGust: null,
    },
  };
}

function hoverRms(withObserver: boolean, steps = 30_000): number {
  const config = makeHex({ groundPlane: true });
  const gains = defaultControllerParams(config);
  const params = constantWindParams();
  const plant = {
    config,
    params: gains,
    ...(withObserver ? { observer: DEFAULT_OBSERVER_PARAMS } : {}),
  };
  let state: CoreState = {
    multirotor: {
      body: {
        position: [0, 0, 5],
        velocity: [0, 0, 0],
        orientation: [...QUAT_IDENTITY],
        angularVelocity: [0, 0, 0],
      },
      motorSpeeds: hoverMotorSpeeds(config),
    },
    controller: initialControllerState(),
    disturbance: createDisturbanceState(params),
    disturbanceParams: params,
    diagnostics: null,
    trueConfig: config,
  };
  let sumSquared = 0;
  let count = 0;
  for (let step = 0; step < steps; step++) {
    const result = simulateStep(state, plant, { position: [0, 0, 5], yaw: 0 }, 0.001);
    if ((step + 1) * 0.001 >= 10) {
      const p = result.state.body.position;
      sumSquared += p[0] * p[0] + p[1] * p[1] + (p[2] - 5) * (p[2] - 5);
      count++;
    }
    state = {
      ...state,
      multirotor: result.state,
      controller: result.controller,
      disturbance: result.disturbance,
      diagnostics: result.diagnostics,
      trueConfig: result.trueConfig,
    };
  }
  return Math.sqrt(sumSquared / count);
}

describe("observer in the closed loop", () => {
  it("reduces hover drift under constant wind without the observer changing physics", () => {
    const baseline = hoverRms(false);
    const rejected = hoverRms(true);
    expect(rejected).toBeLessThan(baseline);
    expect(baseline).toBeGreaterThan(0.1);
  });
});
