import { describe, expect, it } from "vitest";
import { distToZone } from "../../src/ops/engine/geometry";
import { OpsRuntime } from "../../src/ops/engine/opsRuntime";
import { defaultSiteAirspace, type SiteAirspaceConfig } from "../../src/ops/types/airspace";

function runUntil(
  rt: OpsRuntime,
  done: (rt: OpsRuntime) => boolean,
  maxSteps: number,
): number {
  let steps = 0;
  while (steps < maxSteps && !done(rt)) {
    rt.tick();
    steps++;
  }
  return steps;
}

describe("OpsRuntime", () => {
  it("reset clears fault toggles (rain fault does not survive a reset)", () => {
    const rt = new OpsRuntime(defaultSiteAirspace(), { seed: 1 });
    rt.setFaults({ rainFault: true });
    rt.reset(1);
    rt.tick();
    expect(rt.fsm.activeFailsafe).toBeNull();
  });

  it("flies a goto: dock opens, takeoff, route, hover at target", () => {
    const rt = new OpsRuntime(defaultSiteAirspace(), { seed: 3 });
    rt.submit({ kind: "goto", target: { x: 25, y: -15, z: 12 }, speedMs: 4 });
    runUntil(rt, (r) => r.state === "HOVER", 90_000);
    expect(rt.state).toBe("HOVER");
    const s = rt.currentSnapshot;
    const err = Math.hypot(s.positionEnu.x - 25, s.positionEnu.y + 15, s.positionEnu.z - 12);
    expect(err).toBeLessThan(1.5);
    const types = rt.log.map((e) => e.type);
    expect(types).toContain("GOTO_ACCEPTED");
    expect(types).toContain("TAKEOFF");
    expect(types).toContain("HOVER_AT_TARGET");
  }, 60_000);

  it("routes around the Substation NFZ and never enters it", () => {
    const site = defaultSiteAirspace();
    const substation = site.nfzs[0]!;
    const rt = new OpsRuntime(site, { seed: 4 });
    rt.submit({ kind: "goto", target: { x: 85, y: 55, z: 15 }, speedMs: 5 });
    let minDist = Number.POSITIVE_INFINITY;
    let steps = 0;
    while (steps < 150_000 && rt.state !== "HOVER") {
      rt.tick();
      steps++;
      if (steps % 50 === 0) {
        const p = rt.currentSnapshot.positionEnu;
        minDist = Math.min(minDist, distToZone({ x: p.x, y: p.y }, substation));
      }
    }
    expect(rt.state).toBe("HOVER");
    expect(minDist).toBeGreaterThan(0);
    expect(minDist).toBeGreaterThan(2.0);
  }, 60_000);

  it("HIGH_WIND failsafe preempts to RTH", () => {
    const rt = new OpsRuntime(defaultSiteAirspace(), { seed: 6 });
    rt.submit({ kind: "goto", target: { x: 25, y: -15, z: 12 }, speedMs: 4 });
    runUntil(rt, (r) => r.state === "HOVER", 90_000);
    expect(rt.state).toBe("HOVER");
    rt.injectWindOverride({ speedMs: 14, directionDeg: 225, turbulence: 0.5 });
    runUntil(rt, (r) => r.log.some((e) => e.type === "OVERRIDE_RTH"), 30_000);
    const types = rt.log.map((e) => e.type);
    expect(types).toContain("FIRED_HIGH_WIND_SPEED");
    expect(types).toContain("OVERRIDE_RTH");
    expect(rt.state).toBe("RTH");
  }, 60_000);

  it("refuses takeoff when the zone feed is missing (fail closed)", () => {
    const site: SiteAirspaceConfig = { ...defaultSiteAirspace(), zoneDataAvailable: false };
    const rt = new OpsRuntime(site, { seed: 1 });
    rt.submit({ kind: "goto", target: { x: 10, y: 0, z: 10 }, speedMs: 4 });
    rt.runSteps(100);
    expect(rt.state).toBe("DOCKED");
    expect(rt.log.map((e) => e.type)).toContain("BLOCKED_ZONE_FEED_MISSING");
  });

  it("refuses takeoff when the dock sits inside an NFZ", () => {
    const site: SiteAirspaceConfig = {
      ...defaultSiteAirspace(),
      dockPosition: { x: 60, y: 40 },
    };
    const rt = new OpsRuntime(site, { seed: 1 });
    rt.submit({ kind: "goto", target: { x: 10, y: 0, z: 10 }, speedMs: 4 });
    rt.runSteps(100);
    expect(rt.state).toBe("DOCKED");
    expect(rt.log.map((e) => e.type)).toContain("BLOCKED_DOCK_IN_NFZ");
  });

  it("RTH returns, precision-lands and docks (full loop)", () => {
    const rt = new OpsRuntime(defaultSiteAirspace(), { seed: 12 });
    rt.submit({ kind: "goto", target: { x: 20, y: -10, z: 12 }, speedMs: 4 });
    runUntil(rt, (r) => r.state === "HOVER", 90_000);
    expect(rt.state).toBe("HOVER");
    rt.submit({ kind: "override", action: "RTH" });
    runUntil(rt, (r) => r.log.some((e) => e.type === "PL_SEARCH_START"), 120_000);
    const types = rt.log.map((e) => e.type);
    expect(types).toContain("PL_SEARCH_START");
    runUntil(
      rt,
      (r) => r.state === "DOCKED",
      120_000,
    );
    expect(rt.state).toBe("DOCKED");
    expect(rt.currentSnapshot.positionEnu.z).toBeCloseTo(0, 3);
    expect(rt.log.map((e) => e.type)).toContain("DOCK_LANDING_CONTACT");
  }, 60_000);

  it("override LAND lands in place", () => {
    const rt = new OpsRuntime(defaultSiteAirspace(), { seed: 8 });
    rt.submit({ kind: "goto", target: { x: 15, y: -10, z: 12 }, speedMs: 4 });
    runUntil(rt, (r) => r.state === "HOVER", 90_000);
    expect(rt.state).toBe("HOVER");
    rt.submit({ kind: "override", action: "LAND" });
    runUntil(rt, (r) => r.state === "LANDED_SAFE_POINT", 60_000);
    expect(rt.state).toBe("LANDED_SAFE_POINT");
    expect(rt.currentSnapshot.positionEnu.z).toBeCloseTo(0, 3);
  }, 60_000);
});
