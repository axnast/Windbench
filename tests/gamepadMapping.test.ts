import { describe, expect, it } from "vitest";

import {
  DEFAULT_RC_MAPPING,
  gamepadStatusMessage,
  mapGamepad,
  type GamepadSnapshot,
} from "../src/viewer/input/gamepad";

function snapshot(values: readonly number[], connected = true): GamepadSnapshot {
  return { connected, id: "test-pad", axes: [...values], buttons: [] };
}

describe("gamepad mapping", () => {
  it("is neutral when disconnected", () => {
    const command = mapGamepad(snapshot([1, 1, 1, 1], false), DEFAULT_RC_MAPPING);
    expect(command.active).toBe(false);
    expect(command.velocity).toEqual([0, 0, 0]);
    expect(command.yawRate).toBe(0);
  });

  it("is neutral when an axis is missing", () => {
    expect(mapGamepad(snapshot([0, 0, 0]), DEFAULT_RC_MAPPING).active).toBe(false);
  });

  it("is neutral for non-finite axes", () => {
    expect(mapGamepad(snapshot([Number.NaN, 0, 0, 0]), DEFAULT_RC_MAPPING).active).toBe(false);
  });

  it("applies the deadband", () => {
    const small = { ...DEFAULT_RC_MAPPING, deadband: 0.1 };
    expect(mapGamepad(snapshot([0.05, 0, 0, 0]), small).velocity[1]).toBe(0);
  });

  it("is continuous at the deadband edge", () => {
    const mapping = { ...DEFAULT_RC_MAPPING, deadband: 0.1, expo: 1 };
    expect(mapGamepad(snapshot([0.1, 0, 0, 0]), mapping).velocity[1]).toBe(0);
  });

  it("expo is monotonic, odd and bounded", () => {
    const low = mapGamepad(snapshot([0.25, 0, 0, 0]), DEFAULT_RC_MAPPING).velocity[1]!;
    const high = mapGamepad(snapshot([0.75, 0, 0, 0]), DEFAULT_RC_MAPPING).velocity[1]!;
    expect(high).toBeGreaterThan(low);
    expect(high).toBeLessThanOrEqual(DEFAULT_RC_MAPPING.maxHorizontalSpeed);
    const negative = mapGamepad(snapshot([-0.75, 0, 0, 0]), DEFAULT_RC_MAPPING).velocity[1]!;
    expect(negative).toBeCloseTo(-high, 10);
  });

  it("respects inversion flags independently", () => {
    const mapping = { ...DEFAULT_RC_MAPPING, invertPitch: true };
    const command = mapGamepad(snapshot([0, 0.5, 0, 0]), mapping);
    expect(command.velocity[0]).toBeLessThan(0);
  });

  it("clamps to configured maxima", () => {
    const command = mapGamepad(snapshot([1, 1, 1, 1]), DEFAULT_RC_MAPPING);
    expect(Math.abs(command.velocity[0])).toBeLessThanOrEqual(DEFAULT_RC_MAPPING.maxHorizontalSpeed);
    expect(Math.abs(command.velocity[2])).toBeLessThanOrEqual(DEFAULT_RC_MAPPING.maxVerticalSpeed);
    expect(Math.abs(command.yawRate)).toBeLessThanOrEqual(DEFAULT_RC_MAPPING.maxYawRate);
  });

  it("passes raw axes through", () => {
    const command = mapGamepad(snapshot([0.1, 0.2, 0.3, 0.4]), DEFAULT_RC_MAPPING);
    expect([...command.raw]).toEqual([0.1, 0.2, 0.3, 0.4]);
  });

  it("reports connection changes", () => {
    expect(gamepadStatusMessage(true)).toBe("Gamepad connected");
    expect(gamepadStatusMessage(false)).toBe("Gamepad disconnected");
  });
});
