import { describe, expect, it } from "vitest";
import { makeHex } from "../../src/core/multirotor/config";
import {
  envelopeParamsFromConfig,
  envelopeTiltRad,
  envelopeWindMsForTiltRad,
  horizontalDragForceN,
  lockTiltGateRad,
  type EnvelopeParams,
} from "../../src/ops/engine/envelope";

const deg = (rad: number): number => (rad * 180) / Math.PI;
const rad = (deg: number): number => (deg * Math.PI) / 180;

describe("envelope from the committed plant", () => {
  const config = makeHex({ groundPlane: true });
  const p = envelopeParamsFromConfig(config);

  it("reads mass, gravity and the larger horizontal drag", () => {
    expect(p.massKg).toBeCloseTo(1.5, 12);
    expect(p.gravityMs2).toBeCloseTo(9.81, 12);
    expect(p.linearDragNsPerM).toBeCloseTo(0.25, 12);
    expect(p.quadraticDragNs2PerM2).toBeCloseTo(0.02, 12);
  });

  it("reproduces the postmortem closed form (tan theta = drag / mg)", () => {
    for (const w of [1, 4.54, 9, 11.7]) {
      const expected = Math.atan(horizontalDragForceN(p, w) / (p.massKg * p.gravityMs2));
      expect(envelopeTiltRad(p, w)).toBeCloseTo(expected, 12);
    }
  });

  it("9 m/s requires ~14.7 deg of steady tilt", () => {
    expect(deg(envelopeTiltRad(p, 9))).toBeCloseTo(14.73, 2);
  });

  it("a 6 deg cap can hold ~4.5 m/s and no more", () => {
    const w = envelopeWindMsForTiltRad(p, rad(6));
    expect(w).toBeCloseTo(4.54, 2);
    // And the published data: touchdown tilts of 15.2/15.9 deg bracket 9 m/s.
    expect(deg(envelopeTiltRad(p, 9))).toBeLessThan(16);
    expect(deg(envelopeTiltRad(p, 9))).toBeGreaterThan(14);
  });

  it("is level in calm air and monotone in wind", () => {
    expect(envelopeTiltRad(p, 0)).toBe(0);
    let prev = -1;
    for (const w of [0, 1, 2, 5, 9, 12, 20]) {
      const t = envelopeTiltRad(p, w);
      expect(t).toBeGreaterThan(prev);
      prev = t;
    }
  });

  it("treats a negative wind as a magnitude (direction is irrelevant to tilt)", () => {
    expect(envelopeTiltRad(p, -9)).toBeCloseTo(envelopeTiltRad(p, 9), 12);
  });

  it("round-trips wind <-> tilt", () => {
    for (const w of [2, 6, 9, 14]) {
      expect(envelopeWindMsForTiltRad(p, envelopeTiltRad(p, w))).toBeCloseTo(w, 6);
    }
  });

  it("rejects nonsense inputs", () => {
    expect(() => envelopeTiltRad(p, Number.NaN)).toThrow();
    expect(() => envelopeTiltRad(p, Number.POSITIVE_INFINITY)).toThrow();
    expect(() => envelopeWindMsForTiltRad(p, -1)).toThrow();
    expect(() =>
      envelopeTiltRad({ ...p, massKg: 0 }, 5),
    ).toThrow();
  });
});

describe("lock tilt gate", () => {
  const p: EnvelopeParams = {
    massKg: 1.5,
    gravityMs2: 9.81,
    linearDragNsPerM: 0.25,
    quadraticDragNs2PerM2: 0.02,
  };
  const margin = rad(2);
  const floor = rad(6);

  it("is the wind-required tilt plus the margin", () => {
    expect(deg(lockTiltGateRad(p, 9, margin, floor))).toBeCloseTo(16.73, 2);
  });

  it("is floored at the calm-air cap", () => {
    expect(deg(lockTiltGateRad(p, 0, margin, floor))).toBeCloseTo(6, 12);
    expect(deg(lockTiltGateRad(p, 1, margin, floor))).toBeCloseTo(6, 12);
  });

  it("admits the heel a 9 m/s wind demands, unlike a fixed 6 deg cap", () => {
    const gate = lockTiltGateRad(p, 9, margin, floor);
    // Published v1.5 touchdown tilts were 15.2/15.9 deg: inside this gate.
    expect(gate).toBeGreaterThan(rad(15.9));
    // Peak search tilts 12.8-29.2 deg: some passes admitted, the worst not.
    expect(deg(gate)).toBeLessThan(17);
  });
});
