import { describe, expect, it } from "vitest";
import { makeHex } from "../../src/core/multirotor/config";
import {
  checkEnergyFeasibility,
  estimateEnergyNeedWh,
  hoverMechanicalPowerW,
  opsBatteryParams,
  packEnergyWh,
} from "../../src/ops/engine/batteryAdapter";
import { CoreAdapter } from "../../src/ops/engine/coreAdapter";

describe("batteryAdapter hand calculations", () => {
  it("pack energy = capacity x nominal voltage", () => {
    const params = opsBatteryParams(1);
    expect(packEnergyWh(params)).toBeCloseTo(2.2 * 22.2, 9);
  });

  it("demoMultiplier divides effective capacity", () => {
    expect(opsBatteryParams(5).capacityAh).toBeCloseTo(2.2 / 5, 12);
    expect(opsBatteryParams(10).capacityAh).toBeCloseTo(0.22, 12);
  });

  it("hover power matches sum kQ*omega^3 at hover speeds", () => {
    const config = makeHex({ groundPlane: true });
    const p = hoverMechanicalPowerW(config);
    // 1.5 kg hex, thrust/rotor = mg/6, omega = sqrt(T/kT).
    const thrustPerRotor = (1.5 * 9.81) / 6;
    const omega = Math.sqrt(thrustPerRotor / 1e-5);
    const expected = 6 * 1.5e-7 * omega ** 3;
    expect(p).toBeCloseTo(expected, 6);
    expect(p).toBeGreaterThan(0);
  });

  it("energy need: distance/speed x power, demo-scaled", () => {
    const params = opsBatteryParams(1);
    const need = estimateEnergyNeedWh({
      outboundLenM: 100,
      returnLenM: 100,
      cruiseSpeedMs: 10,
      powerW: 360,
      demoMultiplier: 1,
      params,
    });
    // 20 s at 360 W = 7200 J = 2 Wh.
    expect(need).toBeCloseTo(2, 9);
    const scaled = estimateEnergyNeedWh({
      outboundLenM: 100,
      returnLenM: 100,
      cruiseSpeedMs: 10,
      powerW: 360,
      demoMultiplier: 5,
      params,
    });
    expect(scaled).toBeCloseTo(10, 9);
  });

  it("feasibility requires soc_after >= low + margin", () => {
    const params = opsBatteryParams(1);
    const ok = checkEnergyFeasibility({
      outboundLenM: 100,
      returnLenM: 100,
      cruiseSpeedMs: 10,
      powerW: 360,
      demoMultiplier: 1,
      params,
      socPct: 100,
      lowBatterySocPct: 30,
    });
    expect(ok.feasible).toBe(true);
    expect(ok.socAfterPct).toBeCloseTo(100 - (100 * 2) / (2.2 * 22.2), 6);

    const bad = checkEnergyFeasibility({
      outboundLenM: 5000,
      returnLenM: 5000,
      cruiseSpeedMs: 10,
      powerW: 360,
      demoMultiplier: 1,
      params,
      socPct: 40,
      lowBatterySocPct: 30,
    });
    expect(bad.feasible).toBe(false);
  });
});

describe("core battery integration", () => {
  function drainedSocAfter(multiplier: number, steps: number): number {
    const adapter = new CoreAdapter({ demoMultiplier: multiplier });
    adapter.reset(7);
    adapter.setPositionSetpoint({ x: 0, y: 0, z: 5 }, 3);
    let snap = adapter.currentSnapshot();
    for (let i = 0; i < steps; i++) snap = adapter.step();
    return 100 - snap.socPct;
  }

  it("SOC drains in flight and gust raises power draw", () => {
    const calm = drainedSocAfter(10, 3000);
    expect(calm).toBeGreaterThan(0);

    const gusty = new CoreAdapter({ demoMultiplier: 10 });
    gusty.reset(7);
    gusty.injectWindOverride({ speedMs: 10, directionDeg: 225, turbulence: 2 });
    gusty.setPositionSetpoint({ x: 0, y: 0, z: 5 }, 3);
    let snap = gusty.currentSnapshot();
    let peakPower = 0;
    for (let i = 0; i < 3000; i++) {
      snap = gusty.step();
      peakPower = Math.max(peakPower, snap.powerW);
    }
    expect(100 - snap.socPct).toBeGreaterThan(calm);
    expect(snap.windVectorEnu.x).toBeLessThan(-5);
    expect(peakPower).toBeGreaterThan(0);
  });

  it("demoMultiplier scales drain (10x drains much faster than 1x)", () => {
    const slow = drainedSocAfter(1, 3000);
    const fast = drainedSocAfter(10, 3000);
    expect(fast).toBeGreaterThan(slow * 5);
  });
});
