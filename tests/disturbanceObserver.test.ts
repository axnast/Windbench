import { describe, expect, it } from "vitest";

import { defaultControllerParams } from "../src/core/control/controller";
import {
  DEFAULT_OBSERVER_PARAMS,
  initialObserverState,
  observerStep,
  validateObserverParams,
  type ObserverParams,
} from "../src/core/control/disturbanceObserver";
import type { Measurement } from "../src/core/control/types";
import { makeHex } from "../src/core/multirotor/config";

const config = makeHex({ groundPlane: true });
const nominal = defaultControllerParams(config);
const hoverAcceleration = -nominal.gravity[2]!;
const wrench = [nominal.mass * hoverAcceleration, 0, 0, 0] as const;

/** An ideal accelerometer reads thrust/m along body z at hover. */
function measurementWith(x: number): Measurement {
  return {
    position: [0, 0, 5],
    velocity: [0, 0, 0],
    orientation: [1, 0, 0, 0],
    angularVelocity: [0, 0, 0],
    specificForce: [x, 0, hoverAcceleration],
  };
}

describe("translational disturbance observer", () => {
  it("is inert when disabled and never asks for an accelerometer", () => {
    const state = initialObserverState();
    const result = observerStep(
      state,
      { ...DEFAULT_OBSERVER_PARAMS, enabled: false },
      {
        position: [0, 0, 5],
        velocity: [0, 0, 0],
        orientation: [1, 0, 0, 0],
        angularVelocity: [0, 0, 0],
      },
      wrench,
      nominal,
      false,
      0.001,
    );
    expect(result.state).toBe(state);
    expect(result.feedforward).toEqual([0, 0, 0]);
    expect(result.disturbance).toEqual([0, 0, 0]);
  });

  it("converges to a constant lateral acceleration", () => {
    // Hover thrust is mg, so a measured specific force of +1 x is a pure
    // +1 m/s^2 disturbance after gravity cancels.
    const measurement = measurementWith(1);
    let state = initialObserverState();
    for (let step = 0; step < 600; step++) {
      state = observerStep(state, DEFAULT_OBSERVER_PARAMS, measurement, wrench, nominal, false, 0.001)
        .state;
    }
    expect(state.initialised).toBe(true);
    expect(state.disturbance[0]).toBeCloseTo(1, 2);
    expect(state.disturbance[1]).toBeCloseTo(0, 2);
    expect(state.disturbance[2]).toBeCloseTo(0, 2);
  });

  it("clamps the estimate and feeds forward its negative", () => {
    const result = observerStep(
      initialObserverState(),
      DEFAULT_OBSERVER_PARAMS,
      measurementWith(50),
      wrench,
      nominal,
      false,
      0.001,
    );
    expect(result.disturbance[0]).toBeCloseTo(8, 12);
    expect(result.feedforward[0]).toBeCloseTo(-8, 12);
    expect(Math.hypot(...result.disturbance)).toBeLessThanOrEqual(8);
  });

  it("resets on contact when configured to", () => {
    let state = initialObserverState();
    for (let step = 0; step < 100; step++) {
      state = observerStep(
        state,
        DEFAULT_OBSERVER_PARAMS,
        measurementWith(2),
        wrench,
        nominal,
        false,
        0.001,
      ).state;
    }
    const reset = observerStep(
      state,
      DEFAULT_OBSERVER_PARAMS,
      measurementWith(2),
      wrench,
      nominal,
      true,
      0.001,
    );
    expect(reset.state.initialised).toBe(false);
    expect(reset.state.disturbance).toEqual([0, 0, 0]);
  });

  it("requires an accelerometer and validates its parameters", () => {
    const plain: Measurement = {
      position: [0, 0, 5],
      velocity: [0, 0, 0],
      orientation: [1, 0, 0, 0],
      angularVelocity: [0, 0, 0],
    };
    expect(() => observerStep(
      initialObserverState(),
      DEFAULT_OBSERVER_PARAMS,
      plain,
      wrench,
      nominal,
      false,
      0.001,
    )).toThrow(RangeError);
    const bad: ObserverParams = { ...DEFAULT_OBSERVER_PARAMS, cutoffHz: 0 };
    expect(() => validateObserverParams(bad)).toThrow(RangeError);
    expect(() => validateObserverParams({ ...DEFAULT_OBSERVER_PARAMS, maxAccel: -1 }))
      .toThrow(RangeError);
  });
});
