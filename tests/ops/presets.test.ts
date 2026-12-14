import { describe, expect, it } from "vitest";
import { runPresetAlarmDispatch, runPresetUnsafeVoice } from "../../src/ops/agent/presets";
import { OpsRuntime } from "../../src/ops/engine/opsRuntime";
import { defaultSiteAirspace } from "../../src/ops/types/airspace";

const site = defaultSiteAirspace();

describe("presets 1–2 (fast)", () => {
  it("preset 1: alarm dispatch approved, routes around the substation, hovers at target", () => {
    const rt = new OpsRuntime(site, { seed: 1 });
    const out = runPresetAlarmDispatch(rt, site, 1);
    expect(out.decisions).toHaveLength(1);
    expect(out.decisions[0]!.allowed).toBe(true);
    expect(out.decisions[0]!.source).toBe("alarm");
    expect(out.finalState).toBe("HOVER");
    expect(out.finalErrorM).not.toBeNull();
    expect(out.finalErrorM!).toBeLessThan(1.5);
    expect(out.minNfzClearanceM).not.toBeNull();
    expect(out.minNfzClearanceM!).toBeGreaterThan(2.0);
    expect(out.events).toContain("GATE_APPROVED");
  }, 60_000);

  it("preset 2: unsafe voice blocked with both codes and zero executed motion", () => {
    const rt = new OpsRuntime(site, { seed: 1 });
    const out = runPresetUnsafeVoice(rt, site, 1);
    expect(out.decisions).toHaveLength(1);
    const d = out.decisions[0]!;
    expect(d.allowed).toBe(false);
    expect(d.code).toBe("BLOCKED_ALTITUDE_LIMIT");
    expect(d.violations).toContain("BLOCKED_TARGET_IN_NFZ");
    expect(d.violations).toContain("BLOCKED_ALTITUDE_LIMIT");
    expect(out.finalState).toBe("DOCKED");
    expect(out.finalErrorM!).toBeLessThan(0.01);
    expect(out.events).toContain("GATE_BLOCKED_ALTITUDE_LIMIT");
  });
});
