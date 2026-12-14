import { describe, expect, it } from "vitest";
import { CoreAdapter } from "../../src/ops/engine/coreAdapter";

describe("CoreAdapter", () => {
  it("exposes dt, mass, rotor count from the core config", () => {
    const a = new CoreAdapter();
    expect(a.dt).toBe(0.001);
    expect(a.massKg).toBeCloseTo(1.5, 9);
    expect(a.rotorCount).toBe(6);
  });

  it("snapshot carries the protocol fields", () => {
    const a = new CoreAdapter();
    a.reset(3);
    const s0 = a.currentSnapshot();
    expect(s0.simTimeSec).toBe(0);
    expect(s0.socPct).toBe(100);
    a.setPositionSetpoint({ x: 0, y: 0, z: 5 }, 3);
    const s1 = a.step();
    expect(s1.simTimeSec).toBeCloseTo(0.001, 12);
    expect(s1.motorThrustsN).toHaveLength(6);
    expect(s1.eulerRad.x).toBeTypeOf("number");
  });

  it("climbs toward a setpoint and settles near it", () => {
    const a = new CoreAdapter();
    a.reset(11);
    a.setPositionSetpoint({ x: 0, y: 0, z: 5 }, 3);
    let s = a.currentSnapshot();
    for (let i = 0; i < 15_000 && s.positionErrorM > 0.2; i++) s = a.step();
    expect(s.positionEnu.z).toBeGreaterThan(4.5);
    expect(s.positionEnu.z).toBeLessThan(5.5);
    expect(s.contacted).toBe(false);
  });

  it("is deterministic: same seed and commands give identical trajectories", () => {
    const run = (): number[] => {
      const a = new CoreAdapter();
      a.reset(42);
      a.injectWindOverride({ speedMs: 5, directionDeg: 90, turbulence: 1 });
      a.setPositionSetpoint({ x: 10, y: 0, z: 5 }, 4);
      const out: number[] = [];
      for (let i = 0; i < 5000; i++) {
        const s = a.step();
        if (i % 250 === 0) out.push(s.positionEnu.x, s.positionEnu.y, s.positionEnu.z, s.socPct);
      }
      return out;
    };
    expect(run()).toEqual(run());
  });

  it("different seeds diverge under stochastic wind", () => {
    const run = (seed: number): number => {
      const a = new CoreAdapter();
      a.reset(seed);
      a.injectWindOverride({ speedMs: 5, directionDeg: 0, turbulence: 3 });
      a.setPositionSetpoint({ x: 0, y: 0, z: 5 }, 4);
      let s = a.currentSnapshot();
      for (let i = 0; i < 8000; i++) s = a.step();
      return s.positionEnu.y;
    };
    expect(run(1)).not.toBeCloseTo(run(2), 6);
  });

  it("vertical descent reaches ground contact", () => {
    const a = new CoreAdapter();
    a.reset(5);
    a.setPositionSetpoint({ x: 0, y: 0, z: 5 }, 3);
    let s = a.currentSnapshot();
    for (let i = 0; i < 15_000 && s.positionErrorM > 0.3; i++) s = a.step();
    a.setVerticalDescent(0.5);
    let contacted = false;
    for (let i = 0; i < 15_000; i++) {
      s = a.step();
      if (s.contacted) { contacted = true; break; }
    }
    expect(contacted).toBe(true);
    expect(s.positionEnu.z).toBeCloseTo(0, 6);
  });

  it("profile switch to tuned changes gains without a reset", () => {
    const a = new CoreAdapter();
    a.reset(9);
    expect(a.controllerProfile).toBe("default");
    a.setControllerProfile("tuned");
    expect(a.controllerProfile).toBe("tuned");
    a.setPositionSetpoint({ x: 0, y: 0, z: 5 }, 3);
    const s = a.step();
    expect(Number.isFinite(s.positionEnu.z)).toBe(true);
  });
});
