/**
 * v1.5.2 held-out storm study (protocol §5, frozen 2026-12-30): seeds
 * 5001-5100, both profiles, at G* = 9 m/s (no recalibration; ops code is
 * identical to the v1.5.1 commit). ONE-SHOT: refuses to run if a lock exists
 * unless --allow-rerun (then outputs are attempt-2 suffixed and must be
 * reported as a second attempt).
 *
 * Runs seed slices in parallel worker processes (same deterministic missions,
 * same seeds — parallelism only changes wall-clock time, not results).
 *
 * Usage: npm run storm:study:v152 [-- --gust 9] [-- --allow-rerun] [-- --workers 8]
 * Writes out/storm-heldout-v152.csv and
 * docs/results/storm-heldout-v152.lock.json.
 */
import { execSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { replayStormAudit, runStormMission, type StormRunResult } from "../src/ops/study/stormStudy";
import { discordantCounts, mcnemarExactPValue, wilsonInterval } from "../src/ops/study/stats";
import { defaultSiteAirspace } from "../src/ops/types/airspace";
import type { ControllerProfileId } from "../src/ops/engine/coreAdapter";

const args = process.argv.slice(2);
const allowRerun = args.includes("--allow-rerun");
const gustArg = args.indexOf("--gust");
const workersArg = args.indexOf("--workers");
const gustMs = gustArg >= 0 ? Number(args[gustArg + 1]) : 9;
if (!Number.isFinite(gustMs)) throw new Error("gust must be a finite number");
const workers = Math.max(1, Math.min(12, workersArg >= 0 ? Number(args[workersArg + 1]) : 10));

const suffix = allowRerun ? "-attempt2" : "";
const lockPath = `docs/results/storm-heldout-v152${suffix}.lock.json`;
const outLockPath = `out/storm-v152${suffix}.lock`;
if (existsSync(lockPath) || existsSync(outLockPath)) {
  throw new Error(
    `held-out lock exists (${lockPath}); refusing to rerun. ` +
      "A second run requires --allow-rerun and must be reported as attempt 2.",
  );
}
if (allowRerun && !existsSync("docs/results/storm-heldout-v152.lock.json")) {
  throw new Error("--allow-rerun given but no original v1.5.2 held-out lock exists");
}

const site = defaultSiteAirspace();
const FIRST = 5001;
const LAST = 5100;
const N = LAST - FIRST + 1;
const profiles: ControllerProfileId[] = ["default", "tuned"];

// Split seeds into contiguous slices, one per worker.
const slices: Array<[number, number]> = [];
const per = Math.ceil(N / workers);
for (let s = FIRST; s <= LAST; s += per) slices.push([s, Math.min(LAST, s + per - 1)]);

function runSlice(start: number, end: number): Promise<StormRunResult[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        "node_modules/tsx/dist/cli.mjs",
        "scripts/stormStudyV152Worker.ts",
        String(start),
        String(end),
        String(gustMs),
      ],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    let buf = "";
    child.stdout.on("data", (d: Buffer) => (buf += d.toString()));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) return reject(new Error(`worker ${start}-${end} exited ${code}`));
      try {
        resolve(JSON.parse(buf) as StormRunResult[]);
      } catch (e) {
        reject(new Error(`worker ${start}-${end} bad JSON: ${String(e)}`));
      }
    });
  });
}

const results: StormRunResult[] = [];
const started = Date.now();
for (const [start, end] of slices) {
  const rows = await runSlice(start, end);
  results.push(...rows);
  const done = results.length / 2;
  process.stdout.write(
    `slice ${start}-${end} done: ${done}/${N} seeds, ${Math.round((Date.now() - started) / 1000)} s\n`,
  );
}
results.sort((a, b) => a.seed - b.seed || (a.profile === b.profile ? 0 : a.profile === "default" ? -1 : 1));

// Audit/replay check on seed 5001 default (protocol §5 safety invariant).
const auditRun = runStormMission(site, { seed: 5001, gustMs, profile: "default", collectAudit: true });
if (auditRun.audit !== undefined) {
  const replay = replayStormAudit(auditRun.audit, site);
  console.log(`audit replay seed=5001: matches=${replay.matches}`);
  if (!replay.matches) throw new Error("replay hash mismatch on audited run");
  writeFileSync(`out/storm-audit-5001${suffix}.json`, JSON.stringify(auditRun.audit, null, 2));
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
const csvPath = `out/storm-heldout-v152${suffix}.csv`;
writeFileSync(csvPath, [header, ...csvLines].join("\n") + "\n");

const seeds = Array.from({ length: N }, (_, i) => FIRST + i);
const dockBy = (p: ControllerProfileId) =>
  seeds.map((s) => results.find((r) => r.seed === s && r.profile === p)!.dockLanding);
const armDefault = dockBy("default");
const armTuned = dockBy("tuned");
const count = (xs: boolean[]) => xs.filter(Boolean).length;
const discord = discordantCounts({ armA: armTuned, armB: armDefault });
const stats = {
  gustMs,
  seeds: [FIRST, LAST],
  nSeeds: N,
  defaultDock: count(armDefault),
  tunedDock: count(armTuned),
  defaultWilson: wilsonInterval(count(armDefault), N),
  tunedWilson: wilsonInterval(count(armTuned), N),
  discordant: discord,
  mcnemarExactP: mcnemarExactPValue(discord.b, discord.c),
  nfzEntries: results.filter((r) => r.minNfzClearanceM < 0).length,
  geofenceBreaches: results.filter((r) => r.geofenceBreach).length,
  crashes: results.filter((r) => r.crashed).length,
};

mkdirSync("docs/results", { recursive: true });
const commit = execSync("git rev-parse HEAD").toString().trim();
const lock = {
  version: 1,
  attempt: allowRerun ? 2 : 1,
  date: "2026-12-30",
  commit,
  gustMs,
  seeds: [FIRST, LAST],
  csv: csvPath,
  stats,
};
writeFileSync(lockPath, JSON.stringify(lock, null, 2) + "\n");
writeFileSync(outLockPath, JSON.stringify(lock, null, 2) + "\n");
console.log(JSON.stringify(stats, null, 2));
console.log(`wrote ${csvPath} and ${lockPath}`);
