/**
 * v1.5.1 held-out storm study (protocol §5, frozen 2026-12-30): seeds
 * 4001-4020, both profiles, at G* from the v1.5.1 calibration. ONE-SHOT:
 * refuses to run if a lock exists unless --allow-rerun (then outputs are
 * attempt-2 suffixed and must be reported as a second attempt).
 *
 * Usage: npm run storm:study:v151 [-- --gust 9] [-- --allow-rerun]
 * Writes out/storm-heldout-v151.csv and
 * docs/results/storm-heldout-v151.lock.json (attempt-2 variants on rerun).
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
const calibration = JSON.parse(readFileSync("out/storm-calibration-v151.json", "utf8")) as {
  gStar: number | null;
};
if (calibration.gStar === null) {
  throw new Error("v1.5.1 calibration produced no G*; protocol §4 stops the study");
}
const gustMs = gustArg >= 0 ? Number(args[gustArg + 1]) : calibration.gStar;
if (!Number.isFinite(gustMs)) throw new Error("gust must be a finite number");

const suffix = allowRerun ? "-attempt2" : "";
const lockPath = `docs/results/storm-heldout-v151${suffix}.lock.json`;
const outLockPath = `out/storm-v151${suffix}.lock`;
if (existsSync(lockPath) || existsSync(outLockPath)) {
  throw new Error(
    `held-out lock exists (${lockPath}); refusing to rerun. ` +
      "A second run requires --allow-rerun and must be reported as attempt 2.",
  );
}
if (allowRerun && !existsSync("docs/results/storm-heldout-v151.lock.json")) {
  throw new Error("--allow-rerun given but no original v1.5.1 held-out lock exists");
}

const site = defaultSiteAirspace();
const seeds = Array.from({ length: 20 }, (_, i) => 4001 + i);
const profiles: ControllerProfileId[] = ["default", "tuned"];
const results: StormRunResult[] = [];

for (const seed of seeds) {
  for (const profile of profiles) {
    const collectAudit = seed === 4001 && profile === "default";
    const r = runStormMission(site, { seed, gustMs, profile, collectAudit });
    results.push(r);
    console.log(
      `seed=${seed} profile=${profile} outcome=${r.outcome} dock=${r.dockLanding} rtsl=${r.rtslFallback} socTd=${r.socAtTouchdownPct?.toFixed(1) ?? "-"}`,
    );
    if (collectAudit && r.audit !== undefined) {
      const replay = replayStormAudit(r.audit, site);
      console.log(`audit replay seed=4001: matches=${replay.matches}`);
      if (!replay.matches) throw new Error("replay hash mismatch on audited run");
      writeFileSync(`out/storm-audit-4001${suffix}.json`, JSON.stringify(r.audit, null, 2));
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
const csvPath = `out/storm-heldout-v151${suffix}.csv`;
writeFileSync(csvPath, [header, ...csvLines].join("\n") + "\n");

const dockBy = (p: ControllerProfileId) =>
  seeds.map((s) => results.find((r) => r.seed === s && r.profile === p)!.dockLanding);
const armDefault = dockBy("default");
const armTuned = dockBy("tuned");
const count = (xs: boolean[]) => xs.filter(Boolean).length;
const discord = discordantCounts({ armA: armTuned, armB: armDefault });
const stats = {
  gustMs,
  seeds: [4001, 4020],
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
  date: "2026-12-30",
  commit,
  gustMs,
  seeds: [4001, 4020],
  csv: csvPath,
  stats,
};
writeFileSync(lockPath, JSON.stringify(lock, null, 2) + "\n");
writeFileSync(outLockPath, JSON.stringify(lock, null, 2) + "\n");
console.log(JSON.stringify(stats, null, 2));
console.log(`wrote ${csvPath} and ${lockPath}`);
