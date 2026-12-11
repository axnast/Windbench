import { describe, expect, it } from "vitest";

import type { Setpoint } from "../src/core/control/types";
import type { RcCommand } from "../src/viewer/input/gamepad";
import { manualSetpoint } from "../src/viewer/sim/manual";

const base: Setpoint = { position: [0, 0, 5], yaw: 0 };

function command(velocity: readonly [number, number, number], yawRate = 0, active = true): RcCommand {
  return { active, velocity: [...velocity], yawRate, raw: [] };
}

describe("manualSetpoint", () => {
  it("returns the same object for an inactive command", () => {
    expect(manualSetpoint(base, command([1, 0, 0], 0, false), 0.016)).toBe(base);
  });

  it("moves the target forward at the commanded velocity", () => {
    const next = manualSetpoint(base, command([2, 0, 0]), 0.016);
    expect(next.position[0]).toBeCloseTo(0.032, 9);
    expect(next.velocity).toEqual([2, 0, 0]);
  });

  it("advances at the commanded speed regardless of call rate", () => {
    let fast = base;
    for (let index = 0; index < 60; index++) {
      fast = manualSetpoint(fast, command([1, 0, 0]), 1 / 60);
    }
    let slow = base;
    for (let index = 0; index < 600; index++) {
      slow = manualSetpoint(slow, command([1, 0, 0]), 1 / 600);
    }
    expect(fast.position[0]).toBeCloseTo(1, 12);
    expect(slow.position[0]).toBeCloseTo(1, 12);
  });

  it("wraps yaw", () => {
    const next = manualSetpoint({ ...base, yaw: Math.PI - 0.05 }, command([0, 0, 0], 1), 0.1);
    expect(next.yaw).toBeLessThan(-Math.PI + 0.1);
  });

  it("rejects invalid dt", () => {
    expect(() => manualSetpoint(base, command([1, 0, 0]), 0)).toThrow(RangeError);
    expect(() => manualSetpoint(base, command([1, 0, 0]), Number.NaN)).toThrow(RangeError);
  });
});
