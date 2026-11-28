import { describe, expect, it } from "vitest";

import {
  defaultControllerParams,
  initialControllerState,
  rateStep,
} from "../src/core/control/controller";
import type { Measurement } from "../src/core/control/types";
import { makeHex } from "../src/core/multirotor/config";

/** Snapshot captured at v1.0.0 before caching per-axis PID configs. */
const EXPECTED_TORQUE = [0.013596093750000001, 0.041960156250000005, 0.07032421875];

describe("rate-step allocation", () => {
  it("keeps the pre-optimisation arithmetic bit-for-bit", () => {
    const config = makeHex();
    const params = defaultControllerParams(config);
    const state = initialControllerState();
    const measurement: Measurement = {
      position: [0, 0, 5],
      velocity: [0, 0, 0],
      orientation: [1, 0, 0, 0],
      angularVelocity: [0.1, -0.2, 0.05],
    };
    const result = rateStep(state.rate, [0.2, 0.1, 0.3], measurement, params, 0.001);
    for (let axis = 0; axis < 3; axis++) {
      expect(Object.is(result.torque[axis]!, EXPECTED_TORQUE[axis]!)).toBe(true);
    }
    expect(result.saturated).toEqual([false, false, false]);
  });
});
