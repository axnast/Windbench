import { describe, expect, it } from "vitest";

import { makeHex, makeQuad, makeOcto } from "../src/core/multirotor/config";
import type { MultirotorConfig } from "../src/core/multirotor/config";
import {
  allocationMatrix,
  buildAllocationMatrix,
  buildMixerMatrix,
  mixDetailed,
  mixerMatrix,
} from "../src/core/multirotor/mixer";
import {
  buildMixerPlan,
  mixerPlanFor,
} from "../src/core/multirotor/mixerPlan";

const WRENCHES = [
  [10, 0, 0, 0],
  [10, 1, -1, 0.5],
  [200, 5, -5, 3],
] as const;

function checkMatches(config: MultirotorConfig): void {
  const plan = buildMixerPlan(config);
  for (let row = 0; row < plan.allocation.length; row++) {
    for (let col = 0; col < plan.allocation[row]!.length; col++) {
      expect(Object.is(plan.allocation[row]![col]!, allocationMatrix(config)[row]![col]!)).toBe(true);
    }
  }
  for (let row = 0; row < plan.mixer.length; row++) {
    for (let col = 0; col < plan.mixer[row]!.length; col++) {
      expect(Object.is(plan.mixer[row]![col]!, mixerMatrix(config)[row]![col]!)).toBe(true);
    }
  }
  for (const wrench of WRENCHES) {
    const cached = mixDetailed(config, wrench);
    const copy = { ...config, motors: config.motors.map((motor) => ({ ...motor })) };
    const fresh = mixDetailed(copy, wrench);
    expect(Object.is(cached.saturated, fresh.saturated)).toBe(true);
    for (let index = 0; index < cached.motorSpeeds.length; index++) {
      expect(Object.is(cached.motorSpeeds[index]!, fresh.motorSpeeds[index]!)).toBe(true);
    }
    for (let index = 0; index < 4; index++) {
      expect(Object.is(cached.achieved[index]!, fresh.achieved[index]!)).toBe(true);
    }
  }
}

describe("mixerPlan", () => {
  it("matches fresh geometry for a hex", () => {
    checkMatches(makeHex({ groundPlane: true }));
  });

  it("matches fresh geometry for a quad", () => {
    checkMatches(makeQuad());
  });

  it("matches fresh geometry for an octo", () => {
    checkMatches(makeOcto());
  });

  it("matches after scaling maxOmega (battery)", () => {
    const base = makeHex();
    const scaled: MultirotorConfig = {
      ...base,
      motors: base.motors.map((motor) => ({ ...motor, maxOmega: motor.maxOmega * 0.85 })),
    };
    checkMatches(scaled);
  });

  it("matches after changing payload mass", () => {
    checkMatches({ ...makeHex(), mass: makeHex().mass + 0.15 });
  });

  it("caches by config identity", () => {
    const config = makeHex();
    expect(mixerPlanFor(config)).toBe(mixerPlanFor(config));
  });

  it("rebuilds when geometry changes", () => {
    const first = makeHex();
    const second: MultirotorConfig = {
      ...first,
      motors: first.motors.map((motor) => ({
        ...motor,
        spin: (motor.spin === 1 ? -1 : 1) as 1 | -1,
      })),
    };
    expect(buildMixerPlan(first).mixer).not.toBe(buildMixerPlan(second).mixer);
  });

  it("keeps public builders returning fresh arrays", () => {
    const config = makeHex();
    expect(buildAllocationMatrix(config)).not.toBe(buildAllocationMatrix(config));
    expect(buildMixerMatrix(config)).not.toBe(buildMixerMatrix(config));
  });
});
