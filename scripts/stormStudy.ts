/**
 * Held-out storm study (protocol §8.2, frozen): seeds 3001-3020, both
 * profiles, at G* from calibration. ONE-SHOT: refuses to run if a lock
 * exists unless --allow-rerun (then outputs are attempt-2 suffixed and must
 * be reported as a second attempt).
 *
 * Usage: npm run storm:study [-- --gust 9] [-- --allow-rerun]
 * Writes out/storm-heldout.csv and docs/results/storm-heldout.lock.json
 * (attempt-2 variants when rerunning).
 */
import { execSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { replayStormAudit, runStormMission, type StormRunResult } from "../src/ops/study/stormStudy";
import { discordantCounts, mcnemarExactPValue, wilsonInterval } from "../src/ops/study/stats";
import { defaultSiteAirspace } from "../src/ops/types/airspace";
import type { ControllerProfileId } from "../src/ops/engine/coreAdapter";

const args = process.argv.slice(2);
const allowRerun = args.includes("--allow-rerun");
const gustArg = args.indexOf("--gust");
const calibration = JSON.parse(readFileSync("out/storm-calibration.json", "utf8")) as { gStar: number };
const gustMs = gustArg >= 0 ? Number(args[gustArg + 1]) : calibration.gStar;
if (!Number.isFinite(gustMs)) throw new Error("gust must be a finite number");

const suffix = allowRerun ? "-attempt2" : "";
const lockPath = `docs/results/storm-heldout${suffix}.lock.json`;
const outLockPath = `out/storm${suffix}.lock`;
if (existsSync(lockPath) || existsSync(outLockPath)) {
  throw new Error(
    `held-out lock exists (${lockPath}); refusing to rerun. ` +
      "A second run requires --allow-rerun and must be reported as attempt 2.",
  );
}
if (allowRerun && !existsSync("docs/results/storm-heldout.lock.json")) {
  throw new Error("--allow-rerun given but no original held-out lock exists");
}

const site = defaultSiteAirspace();
const seeds = Array.from({ length: 20 }, (_, i) => 3001 + i);
const profiles: ControllerProfileId[] = ["default", "tuned"];
const results: StormRunResult[] = [];

for (const seed of seeds) {
  for (const profile of profiles) {
    const collectAudit = seed === 3001 && profile === "default";
    const r = runStormMission(site, { seed, gustMs, profile, collectAudit });
    results.push(r);
    console.log(
      `seed=${seed} profile=${profile} outcome=${r.outcome} dock=${r.dockLanding} rtsl=${r.rtslFallback} socTd=${r.socAtTouchdownPct?.toFixed(1) ?? "-"}`,
    );
    if (collectAudit && r.audit !== undefined) {
      const replay = replayStormAudit(r.audit, site);
      console.log(`audit replay seed=3001: matches=${replay.matches}`);
      if (!replay.matches) throw new Error("replay hash mismatch on audited run");
      writeFileSync(`out/storm-audit-3001${suffix}.json`, JSON.stringify(r.audit, null, 2));
    }
  }
}

const header = [
  "seed", "profile", "gustMs", "outcome", "crashed", "survived", "dockLanding",
  "rtslFallback", "lockTimeSec", "peakSearchErrorM", "peakMotorSaturationPct",
  "energyUsedWh", "socAtTouchdownPct", "touchdownHorizontalSpeedMs",
  "touchdownVerticalSpeedMs", "touchdownTiltDeg", "minNfzClearanceM",
  "geofenceBreach", "simTimeSec",
].join(",");
const csvLines = results.map((r) =>
  [
    r.seed, r.profile, r.gustMs, r.outcome, r.crashed, r.survived, r.dockLanding,
    r.rtslFallback, r.lockTimeSec ?? "", r.peakSearchErrorM ?? "",
    r.peakMotorSaturationPct.toFixed(3), r.energyUsedWh.toFixed(4),
    r.socAtTouchdownPct ?? "", r.touchdownHorizontalSpeedMs ?? "",
    r.touchdownVerticalSpeedMs ?? "", r.touchdownTiltDeg ?? "",
    r.minNfzClearanceM.toFixed(3), r.geofenceBreach, r.simTimeSec.toFixed(3),
  ].join(","),
);
const csvPath = `out/storm-heldout${suffix}.csv`;
writeFileSync(csvPath, [header, ...csvLines].join("\n") + "\n");

const dockBy = (p: ControllerProfileId) =>
  seeds.map((s) => results.find((r) => r.seed === s && r.profile === p)!.dockLanding);
const armDefault = dockBy("default");
const armTuned = dockBy("tuned");
const count = (xs: boolean[]) => xs.filter(Boolean).length;
const discord = discordantCounts({ armA: armTuned, armB: armDefault });
const stats = {
  gustMs,
  seeds: [3001, 3020],
  defaultDock: count(armDefault),
  tunedDock: count(armTuned),
  defaultWilson: wilsonInterval(count(armDefault), 20),
  tunedWilson: wilsonInterval(count(armTuned), 20),
  discordant: discord,
  mcnemarExactP: mcnemarExactPValue(discord.b, discord.c),
  nfzEntries: results.filter((r) => r.minNfzClearanceM < 0).length,
  geofenceBreaches: results.filter((r) => r.geofenceBreach).length,
  crashes: results.filter((r) => r.crashed).length,
};

const commit = execSync("git rev-parse HEAD").toString().trim();
const lock = {
  version: 1,
  attempt: allowRerun ? 2 : 1,
  date: "2026-12-14",
  commit,
  gustMs,
  seeds: [3001, 3020],
  csv: csvPath,
  stats,
};
writeFileSync(lockPath, JSON.stringify(lock, null, 2) + "\n");
writeFileSync(outLockPath, JSON.stringify(lock, null, 2) + "\n");
console.log(JSON.stringify(stats, null, 2));
console.log(`wrote ${csvPath} and ${lockPath}`);
