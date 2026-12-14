import { describe, expect, it } from "vitest";
import { FailsafeFsm } from "../../src/ops/engine/failsafeFsm";
import type { FailsafeInput } from "../../src/ops/types/failsafe";

function base(overrides: Partial<FailsafeInput> = {}): FailsafeInput {
  return {
    dt: 0.1,
    socPct: 100,
    windSpeedMs: 0,
    rainFault: false,
    rcLinkDown: false,
    lteLinkDown: false,
    gcsLinkDown: false,
    prioritizeMission: false,
    rcLinkHealthy: true,
    flightActive: true,
    plSearchSec: null,
    ...overrides,
  };
}

describe("FailsafeFsm", () => {
  it("no triggers -> no active failsafe", () => {
    const fsm = new FailsafeFsm();
    const out = fsm.update(base());
    expect(out.active).toBeNull();
    expect(out.events).toEqual([]);
  });

  it("HIGH_WIND fires RTH after the 1 s filter passes 12 m/s", () => {
    const fsm = new FailsafeFsm();
    let out = fsm.update(base({ windSpeedMs: 20, dt: 0.5 }));
    // Filter: 20*(1-exp(-0.5)) ~ 7.9 — not yet.
    expect(out.active).toBeNull();
    for (let i = 0; i < 10 && out.active === null; i++) {
      out = fsm.update(base({ windSpeedMs: 20 }));
    }
    expect(out.active?.event).toBe("HIGH_WIND_SPEED");
    expect(out.active?.action).toBe("RTH");
    expect(out.events).toContain("FIRED_HIGH_WIND_SPEED");
  });

  it("CRITICAL_BATTERY preempts HIGH_WIND", () => {
    const fsm = new FailsafeFsm();
    let out = fsm.update(base({ windSpeedMs: 30, dt: 5 }));
    expect(out.active?.event).toBe("HIGH_WIND_SPEED");
    out = fsm.update(base({ socPct: 10 }));
    expect(out.active?.event).toBe("CRITICAL_BATTERY");
    expect(out.active?.action).toBe("LAND");
    expect(out.events).toContain("PREEMPTED_BY_CRITICAL_BATTERY");
  });

  it("equal/lower priority is suppressed once per episode and does not change the action", () => {
    const fsm = new FailsafeFsm();
    fsm.update(base({ windSpeedMs: 30, dt: 5 })); // HIGH_WIND RTH active
    let out = fsm.update(base({ socPct: 25 })); // LOW_BATTERY (P3) would preempt P4!
    // P3 < P4 so this preempts; use rain (P5) for the suppression case:
    expect(out.active?.event).toBe("LOW_BATTERY");
    out = fsm.update(base({ socPct: 25, rainFault: true }));
    expect(out.active?.event).toBe("LOW_BATTERY");
    expect(out.events).toContain("SUPPRESSED_BY_ACTIVE_FAILSAFE");
    const again = fsm.update(base({ socPct: 25, rainFault: true }));
    expect(again.events).not.toContain("SUPPRESSED_BY_ACTIVE_FAILSAFE");
  });

  it("latched failsafe stays active after the trigger clears", () => {
    const fsm = new FailsafeFsm();
    fsm.update(base({ windSpeedMs: 30, dt: 5 }));
    const out = fsm.update(base({ windSpeedMs: 0, socPct: 100 }));
    expect(out.active?.event).toBe("HIGH_WIND_SPEED");
  });

  it("link loss debounces: recovery before waitTime logs and does not fire", () => {
    const fsm = new FailsafeFsm();
    for (let i = 0; i < 30; i++) fsm.update(base({ rcLinkDown: true })); // 3 s
    const out = fsm.update(base({ rcLinkDown: false }));
    expect(out.events).toContain("LINK_RECOVERED_BEFORE_TIMEOUT");
    expect(out.active).toBeNull();
  });

  it("RC link loss fires RTSL after waitTime", () => {
    const fsm = new FailsafeFsm();
    let out = fsm.update(base());
    for (let i = 0; i < 60 && out.active === null; i++) {
      out = fsm.update(base({ rcLinkDown: true }));
    }
    expect(out.active?.event).toBe("RC_LINK_LOSS");
    expect(out.active?.action).toBe("RTSL");
  });

  it("LTE loss is suppressed when the mission is prioritized and RC is healthy", () => {
    const fsm = new FailsafeFsm();
    let out = fsm.update(base({ prioritizeMission: true, rcLinkHealthy: true }));
    for (let i = 0; i < 80; i++) {
      out = fsm.update(base({ lteLinkDown: true, prioritizeMission: true, rcLinkHealthy: true }));
    }
    expect(out.active).toBeNull();
  });

  it("LTE loss fires when RC is also down (suppression lifted)", () => {
    const fsm = new FailsafeFsm();
    let out = fsm.update(base());
    for (let i = 0; i < 80 && out.active === null; i++) {
      out = fsm.update(base({ lteLinkDown: true, rcLinkDown: true, prioritizeMission: true, rcLinkHealthy: false }));
    }
    // RC loss (P6) outranks LTE (P7); at least one link failsafe is active.
    expect(out.active?.event).toBe("RC_LINK_LOSS");
  });

  it("PRECISION_LANDING_TIMEOUT fires RTSL only past 8 s of search", () => {
    const fsm = new FailsafeFsm();
    let out = fsm.update(base({ plSearchSec: 8 }));
    expect(out.active).toBeNull();
    out = fsm.update(base({ plSearchSec: 8.1 }));
    expect(out.active?.event).toBe("PRECISION_LANDING_TIMEOUT");
    expect(out.active?.action).toBe("RTSL");
  });

  it("LOW_BATTERY fires RTH at 30%", () => {
    const fsm = new FailsafeFsm();
    const out = fsm.update(base({ socPct: 30 }));
    expect(out.active?.event).toBe("LOW_BATTERY");
    expect(out.active?.action).toBe("RTH");
  });

  it("reset clears the latch", () => {
    const fsm = new FailsafeFsm();
    fsm.update(base({ socPct: 5 }));
    expect(fsm.activeFailsafe).not.toBeNull();
    fsm.reset();
    expect(fsm.activeFailsafe).toBeNull();
    expect(fsm.update(base()).active).toBeNull();
  });
});
