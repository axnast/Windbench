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

  it("moves the target forward", () => {
    const next = manualSetpoint(base, command([2, 0, 0]), 0.016);
    expect(next.position[0]).toBeCloseTo(0.4, 9);
    expect(next.velocity).toEqual([2, 0, 0]);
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
