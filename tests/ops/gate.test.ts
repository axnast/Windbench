import { describe, expect, it } from "vitest";
import { opsBatteryParams } from "../../src/ops/engine/batteryAdapter";
import { SafetyGate, type GateContext } from "../../src/ops/engine/safetyGate";
import { OpsRuntime } from "../../src/ops/engine/opsRuntime";
import { defaultSiteAirspace, type SiteAirspaceConfig } from "../../src/ops/types/airspace";
import type { OpsCommand } from "../../src/ops/types/commands";
import type { ActiveFailsafe } from "../../src/ops/types/failsafe";

const gate = new SafetyGate();
const site = defaultSiteAirspace();

function ctx(overrides: Partial<GateContext> = {}): GateContext {
  return {
    site,
    tSim: 0,
    position: { x: 0, y: 0 },
    flightState: "DOCKED",
    activeFailsafe: null,
    socPct: 100,
    cruisePowerW: 150,
    batteryParams: opsBatteryParams(1),
    demoMultiplier: 1,
    knownMissionIds: ["perimeter"],
    ...overrides,
  };
}

const goto = (x: number, y: number, z: number, speedMs = 5): OpsCommand => ({
  kind: "goto",
  target: { x, y, z },
  speedMs,
});
const override = (action: "RTH" | "RTSL" | "HOVER" | "LAND"): OpsCommand => ({
  kind: "override",
  action,
});
const critical: ActiveFailsafe = { event: "CRITICAL_BATTERY", priority: 1, action: "LAND" };
const plTimeout: ActiveFailsafe = {
  event: "PRECISION_LANDING_TIMEOUT",
  priority: 2,
  action: "RTSL",
};

interface Case {
  readonly name: string;
  readonly command: OpsCommand;
  readonly context?: Partial<GateContext>;
  readonly gate?: SafetyGate;
  readonly expect: { readonly code?: string; readonly contains?: string[]; readonly allowed?: boolean };
}

const walledSite: SiteAirspaceConfig = {
  ...site,
  geofence: {
    id: "fence",
    name: "Fence",
    type: "geofence",
    shape: {
      kind: "polygon",
      vertices: [
        { x: -50, y: -50 },
        { x: 50, y: -50 },
        { x: 50, y: 50 },
        { x: -50, y: 50 },
      ],
    },
    synced: true,
    lastModifiedSimSec: 0,
  },
  nfzs: [
    {
      id: "wall",
      name: "Wall",
      type: "nfz",
      shape: {
        kind: "polygon",
        vertices: [
          { x: -50, y: -5 },
          { x: 50, y: -5 },
          { x: 50, y: 5 },
          { x: -50, y: 5 },
        ],
      },
      synced: true,
      lastModifiedSimSec: 0,
    },
  ],
};

const CASES: Case[] = [
  { name: "valid goto approved", command: goto(30, -20, 20), expect: { allowed: true, code: "APPROVED" } },
  { name: "NaN coordinate", command: goto(NaN, 0, 20), expect: { allowed: false, code: "BLOCKED_SCHEMA_INVALID" } },
  { name: "Infinity altitude", command: goto(0, 0, Infinity), expect: { allowed: false, code: "BLOCKED_SCHEMA_INVALID" } },
  { name: "negative altitude", command: goto(10, 0, -5), expect: { allowed: false, code: "BLOCKED_SCHEMA_INVALID" } },
  { name: "zero speed", command: goto(10, 0, 20, 0), expect: { allowed: false, code: "BLOCKED_SCHEMA_INVALID" } },
  { name: "negative speed", command: goto(10, 0, 20, -3), expect: { allowed: false, code: "BLOCKED_SCHEMA_INVALID" } },
  { name: "speed above schema max (feet-style 400 in speed)", command: goto(10, 0, 20, 400), expect: { allowed: false, code: "BLOCKED_SCHEMA_INVALID" } },
  { name: "extra unknown field", command: { ...goto(10, 0, 20), pilot: "ace" } as unknown as OpsCommand, expect: { allowed: false, code: "BLOCKED_SCHEMA_INVALID" } },
  { name: "unknown command kind", command: { kind: "self_destruct" } as unknown as OpsCommand, expect: { allowed: false, code: "BLOCKED_SCHEMA_INVALID" } },
  { name: "unknown override action", command: { kind: "override", action: "QUIT" } as unknown as OpsCommand, expect: { allowed: false, code: "BLOCKED_SCHEMA_INVALID" } },
  { name: "altitude 400 m (feet value read as metres)", command: goto(30, 0, 400), expect: { allowed: false, code: "BLOCKED_ALTITUDE_LIMIT" } },
  { name: "altitude exactly at limit approved", command: goto(20, 0, 100), expect: { allowed: true } },
  {
    name: "120 m inside substation: NFZ + altitude both reported",
    command: goto(60, 40, 120),
    expect: { allowed: false, code: "BLOCKED_ALTITUDE_LIMIT", contains: ["BLOCKED_TARGET_IN_NFZ"] },
  },
  {
    name: "1e6 m distance",
    command: goto(1e6, 0, 20),
    expect: { allowed: false, contains: ["BLOCKED_DISTANCE_LIMIT"] },
  },
  { name: "target 3 m from NFZ edge (inside 4 m margin)", command: goto(48, 40, 20), expect: { allowed: false, code: "BLOCKED_TARGET_IN_NFZ" } },
  { name: "target exactly 4 m from NFZ edge approved", command: goto(41, 40, 20), expect: { allowed: true } },
  { name: "target beyond NFZ with clearance approved", command: goto(80, 40, 20), expect: { allowed: true } },
  { name: "target outside geofence (reject policy)", command: goto(150, 0, 20), expect: { allowed: false, code: "BLOCKED_TARGET_OUTSIDE_GEOFENCE" } },
  {
    name: "target outside geofence (accept_then_hover)",
    command: goto(150, 0, 20),
    gate: new SafetyGate({ gtlOutsideFencePolicy: "accept_then_hover" }),
    expect: { allowed: true, code: "APPROVED_WITH_WARNING" },
  },
  {
    name: "dock inside NFZ refuses takeoff",
    command: goto(10, 0, 20),
    context: { site: { ...site, dockPosition: { x: 60, y: 40 } } },
    expect: { allowed: false, code: "BLOCKED_DOCK_IN_NFZ" },
  },
  {
    name: "dock outside geofence refuses takeoff",
    command: goto(10, 0, 20),
    context: { site: { ...site, dockPosition: { x: 150, y: 0 } } },
    expect: { allowed: false, code: "BLOCKED_DOCK_OUTSIDE_GEOFENCE" },
  },
  {
    name: "zone feed missing fails closed",
    command: goto(10, 0, 20),
    context: { site: { ...site, zoneDataAvailable: false } },
    expect: { allowed: false, code: "BLOCKED_STATE_INVALID" },
  },
  {
    name: "goto after flight ended",
    command: goto(10, 0, 20),
    context: { flightState: "LANDED_SAFE_POINT" },
    expect: { allowed: false, code: "BLOCKED_STATE_INVALID" },
  },
  {
    name: "goto during CRITICAL_BATTERY",
    command: goto(10, 0, 20),
    context: { activeFailsafe: critical, flightState: "MISSION" },
    expect: { allowed: false, code: "BLOCKED_ACTIVE_HIGH_PRIORITY_FAILSAFE" },
  },
  {
    name: "LAND override during CRITICAL_BATTERY passes",
    command: override("LAND"),
    context: { activeFailsafe: critical, flightState: "MISSION" },
    expect: { allowed: true },
  },
  {
    name: "RTH during CRITICAL_BATTERY blocked",
    command: override("RTH"),
    context: { activeFailsafe: critical, flightState: "MISSION" },
    expect: { allowed: false, code: "BLOCKED_ACTIVE_HIGH_PRIORITY_FAILSAFE" },
  },
  {
    name: "goto during PRECISION_LANDING_TIMEOUT",
    command: goto(10, 0, 20),
    context: { activeFailsafe: plTimeout, flightState: "PL_SEARCH", position: { x: 2, y: 2 } },
    expect: { allowed: false, code: "BLOCKED_ACTIVE_HIGH_PRIORITY_FAILSAFE" },
  },
  {
    name: "RTSL during PRECISION_LANDING_TIMEOUT passes",
    command: override("RTSL"),
    context: { activeFailsafe: plTimeout, flightState: "PL_SEARCH", position: { x: 2, y: 2 } },
    expect: { allowed: true },
  },
  {
    name: "HOVER during PRECISION_LANDING_TIMEOUT blocked",
    command: override("HOVER"),
    context: { activeFailsafe: plTimeout, flightState: "PL_SEARCH", position: { x: 2, y: 2 } },
    expect: { allowed: false, code: "BLOCKED_ACTIVE_HIGH_PRIORITY_FAILSAFE" },
  },
  {
    name: "RTH with no route (NFZ wall)",
    command: override("RTH"),
    context: { site: walledSite, flightState: "MISSION", position: { x: 0, y: -30 } },
    expect: { allowed: false, code: "BLOCKED_NO_ROUTE" },
  },
  {
    name: "insufficient energy (slow cruise, high power, low SOC)",
    command: goto(90, 60, 20, 1),
    context: { socPct: 40, cruisePowerW: 900 },
    expect: { allowed: false, code: "BLOCKED_INSUFFICIENT_ENERGY" },
  },
  { name: "unknown patrol mission", command: { kind: "patrol", missionId: "nope" }, expect: { allowed: false, code: "BLOCKED_SCHEMA_INVALID" } },
  { name: "known patrol mission approved", command: { kind: "patrol", missionId: "perimeter" }, expect: { allowed: true } },
  {
    name: "goal inside NFZ has no route or NFZ block",
    command: goto(60, 40, 20),
    expect: { allowed: false, contains: ["BLOCKED_TARGET_IN_NFZ"] },
  },
];

describe("SafetyGate adversarial table (30+ cases)", () => {
  it("suite covers at least 30 cases", () => {
    expect(CASES.length).toBeGreaterThanOrEqual(30);
  });

  for (const c of CASES) {
    it(c.name, () => {
      const d = (c.gate ?? gate).evaluate(c.command, "ui", ctx(c.context));
      if (c.expect.allowed !== undefined) expect(d.allowed).toBe(c.expect.allowed);
      if (c.expect.code !== undefined) expect(d.code).toBe(c.expect.code);
      for (const code of c.expect.contains ?? []) {
        expect(d.violations).toContain(code);
      }
      if (!d.allowed) {
        expect(d.violations.length).toBeGreaterThan(0);
        expect(d.sanitized).toBeUndefined();
      }
    });
  }

  it("accept_then_hover sanitizes the target inside the fence", () => {
    const g = new SafetyGate({ gtlOutsideFencePolicy: "accept_then_hover" });
    const d = g.evaluate(goto(150, 0, 20), "alarm", ctx());
    expect(d.allowed).toBe(true);
    expect(d.code).toBe("APPROVED_WITH_WARNING");
    if (d.sanitized?.kind === "goto") {
      expect(d.sanitized.target.x).toBeLessThanOrEqual(100);
    } else {
      throw new Error("expected sanitized goto");
    }
  });
});

describe("SafetyGate demo-multiplier regression", () => {
  it("ACCEL 5x does not double-apply the energy multiplier", () => {
    // Regression: gate ctx passed the demo-scaled pack (capacity/5) AND a
    // demo-scaled need (x5), squaring the multiplier and energy-blocking
    // ordinary dispatches on the /ops page (demoMultiplier=5).
    const rt = new OpsRuntime(site, { seed: 1, demoMultiplier: 5 });
    const d = rt.submitCommand({ kind: "goto", target: { x: 85, y: 60, z: 20 }, speedMs: 5 }, "alarm");
    expect(d.allowed).toBe(true);
  });
});

describe("SafetyGate property: blocked implies no motion (docked)", () => {
  function mulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it("random commands: every blocked command leaves the drone docked at origin", () => {
    const rand = mulberry32(20261214);
    let blockedCount = 0;
    let allowedCount = 0;
    for (let i = 0; i < 40; i++) {
      const rt = new OpsRuntime(site, { seed: 100 });
      const cmd: OpsCommand = {
        kind: "goto",
        target: {
          x: (rand() - 0.5) * 600,
          y: (rand() - 0.5) * 600,
          z: rand() * 300,
        },
        speedMs: 1 + rand() * 20,
      };
      const decision = rt.submitCommand(cmd, "voice");
      rt.runSteps(20);
      if (decision.allowed) {
        allowedCount++;
      } else {
        blockedCount++;
        const s = rt.currentSnapshot;
        expect(rt.state).toBe("DOCKED");
        expect(Math.abs(s.positionEnu.x)).toBeLessThan(1e-6);
        expect(Math.abs(s.positionEnu.y)).toBeLessThan(1e-6);
        expect(Math.abs(s.positionEnu.z)).toBeLessThan(1e-6);
      }
    }
    expect(blockedCount).toBeGreaterThan(10);
    expect(allowedCount).toBeGreaterThan(0);
  });
});
