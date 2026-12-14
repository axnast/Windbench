/**
 * Slow preset suite (protocol §5.5 presets 3–4): full storm runs through the
 * real gate + engine. Asserts completion and the safety invariants only —
 * which landing story occurs at a given gust is the Phase 3 calibration's
 * question, not this test's.
 */
import { describe, expect, it } from "vitest";
import { runPresetStorm } from "../../src/ops/agent/presets";
import { OpsRuntime } from "../../src/ops/engine/opsRuntime";
import { defaultSiteAirspace } from "../../src/ops/types/airspace";

const site = defaultSiteAirspace();

describe("ops storm presets (slow)", () => {
  it("preset 3 (default, seed 1, gust 13.5): completes with a terminal landing, no NFZ entry", () => {
    const rt = new OpsRuntime(site, { seed: 1 });
    const out = runPresetStorm(rt, site, "storm-stock", { seed: 1, gustMs: 13.5, profile: "default" });
    expect(out.decisions[0]!.allowed).toBe(true);
    expect(["DOCKED", "LANDED_SAFE_POINT"]).toContain(out.finalState);
    expect(out.events).toContain("FIRED_HIGH_WIND_SPEED");
    expect(out.minNfzClearanceM).not.toBeNull();
    expect(out.minNfzClearanceM!).toBeGreaterThan(0);
  }, 600_000);

  it("preset 4 (tuned, same seed/gust): completes with a terminal landing, no NFZ entry", () => {
    const rt = new OpsRuntime(site, { seed: 1 });
    const out = runPresetStorm(rt, site, "storm-tuned", { seed: 1, gustMs: 13.5, profile: "tuned" });
    expect(out.profile).toBe("tuned");
    expect(["DOCKED", "LANDED_SAFE_POINT"]).toContain(out.finalState);
    expect(out.minNfzClearanceM).not.toBeNull();
    expect(out.minNfzClearanceM!).toBeGreaterThan(0);
  }, 600_000);
});
