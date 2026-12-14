/**
 * Slow audit/replay suite (protocol §6.2): a recorded storm run's audit
 * export replays to the identical final state hash.
 */
import { describe, expect, it } from "vitest";
import { verifyAuditChain } from "../../src/ops/engine/auditLog";
import { replayStormAudit, runStormMission } from "../../src/ops/study/stormStudy";
import { defaultSiteAirspace } from "../../src/ops/types/airspace";

const site = defaultSiteAirspace();

describe("storm audit replay (slow)", () => {
  it("recorded run replays to the identical final state hash", () => {
    const run = runStormMission(site, { seed: 1, gustMs: 13.5, profile: "default", collectAudit: true });
    expect(run.audit).toBeDefined();
    // Frozen crash definition (protocol §8.1): touchdown tilt > 20 deg = crash.
    // At gust 13.5 m/s the default profile lands at ~23 deg tilt (dev smoke).
    expect(run.outcome).toBe("CRASH");
    expect(run.touchdownTiltDeg).not.toBeNull();
    expect(run.touchdownTiltDeg!).toBeGreaterThan(20);
    if (run.audit === undefined) return;
    expect(verifyAuditChain(run.audit).ok).toBe(true);
    expect(run.audit.commands.length).toBeGreaterThan(0);

    const replay = replayStormAudit(run.audit, site);
    expect(replay.matches).toBe(true);
    expect(replay.actualFinalStateHash).toBe(replay.expectedFinalStateHash);
  }, 600_000);
});
