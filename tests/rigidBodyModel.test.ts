import { describe, expect, it } from "vitest";

import { mat3Inverse } from "../src/core/math/mat3";
import {
  derivatives,
  derivativesWithModel,
  rigidBodyModel,
  type RigidBodyState,
} from "../src/core/rigidBody";
import { makeHex, rigidBodyParamsOf } from "../src/core/multirotor/config";

function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe("rigidBodyModel", () => {
  it("matches derivatives bit-for-bit for random states", () => {
    const next = random(7);
    const params = rigidBodyParamsOf(makeHex());
    const model = rigidBodyModel(params);
    for (let index = 0; index < 100; index++) {
      const state: RigidBodyState = {
        position: [next() * 10 - 5, next() * 10 - 5, next() * 10],
        velocity: [next() * 4 - 2, next() * 4 - 2, next() * 2 - 1],
        orientation: [1, (next() - 0.5) * 0.1, (next() - 0.5) * 0.1, (next() - 0.5) * 0.1],
        angularVelocity: [next() - 0.5, next() - 0.5, next() - 0.5],
      };
      const inputs = {
        forceWorld: [next() * 20 - 10, next() * 20 - 10, next() * 40] as const,
        torqueBody: [next() - 0.5, next() - 0.5, next() - 0.5] as const,
      };
      const expected = derivatives(state, params, {
        forceWorld: [...inputs.forceWorld],
        torqueBody: [...inputs.torqueBody],
      });
      const actual = derivativesWithModel(state, model, {
        forceWorld: [...inputs.forceWorld],
        torqueBody: [...inputs.torqueBody],
      });
      for (let axis = 0; axis < 3; axis++) {
        expect(Object.is(actual.position[axis]!, expected.position[axis]!)).toBe(true);
        expect(Object.is(actual.velocity[axis]!, expected.velocity[axis]!)).toBe(true);
        expect(Object.is(actual.angularVelocity[axis]!, expected.angularVelocity[axis]!)).toBe(true);
        expect(Object.is(actual.orientation[axis + 1]!, expected.orientation[axis + 1]!)).toBe(true);
      }
      expect(Object.is(actual.orientation[0]!, expected.orientation[0]!)).toBe(true);
    }
  });

  it("precomputes the exact inverse inertia", () => {
    const params = rigidBodyParamsOf(makeHex());
    const expected = mat3Inverse(params.inertia);
    const actual = rigidBodyModel(params).inertiaInverse;
    for (let index = 0; index < 9; index++) {
      expect(Object.is(actual[index]!, expected[index]!)).toBe(true);
    }
  });

  it("rejects invalid params at the model boundary", () => {
    const params = { ...rigidBodyParamsOf(makeHex()), mass: -1 };
    expect(() => rigidBodyModel(params)).toThrow(RangeError);
  });

  it("rejects non-finite inputs in the model path", () => {
    const model = rigidBodyModel(rigidBodyParamsOf(makeHex()));
    const state: RigidBodyState = {
      position: [0, 0, 0],
      velocity: [0, 0, 0],
      orientation: [1, 0, 0, 0],
      angularVelocity: [0, 0, 0],
    };
    expect(() =>
      derivativesWithModel(state, model, {
        forceWorld: [Number.NaN, 0, 0],
        torqueBody: [0, 0, 0],
      }),
    ).toThrow(RangeError);
  });
});
