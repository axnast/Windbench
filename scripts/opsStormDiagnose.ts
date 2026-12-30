/**
 * Dev-seed diagnostic for the v1.5 storm mission (postmortem §2.3, §3).
 *
 * Re-runs the storm mission on DEVELOPMENT seeds only and reports the
 * quantities the postmortem needs: the altitude RTH/RTSL actually fly to,
 * the minimum horizontal error reached during precision search, the peak
 * tilt during search, and the longest in-tolerance dwell (the lock hold).
 *
 * It never touches the spent held-out block (3001-3020) and never writes a
 * lock file — this is a diagnostic, not a study run.
 *
 * Usage: npm run ops:diagnose -- [gustMs] [profile] [seed ...]
 * Defaults: gust 9 m/s, profile "default", seeds 1-8.
 */
import { OpsRuntime } from "../src/ops/engine/opsRuntime";
import { defaultSiteAirspace } from "../src/ops/types/airspace";
import type { ControllerProfileId } from "../src/ops/engine/coreAdapter";

const gustMs = Number(process.argv[2] ?? 9);
const profile = (process.argv[3] ?? "default") as ControllerProfileId;
if (profile !== "default" && profile !== "tuned") {
  throw new RangeError(`unknown profile ${profile} (expected default|tuned)`);
}
const seedArgs = process.argv.slice(4).map(Number);
const seeds = seedArgs.length > 0 ? seedArgs : [1, 2, 3, 4, 5, 6, 7, 8];
if (seeds.some((s) => !Number.isFinite(s) || s < 1 || s > 20)) {
  throw new RangeError("diagnostic seeds must be development seeds 1-20");
}

const site = defaultSiteAirspace();
const lockRadiusM = 0.25;

interface Row {
  seed: number;
  outcome: string;
  rthStartZ: number | null;
  peakZ: number;
  searchStartZ: number | null;
  minSearchErrorM: number | null;
  peakSearchTiltDeg: number | null;
  /** Longest continuous in-tolerance dwell (err < radius and tilt < gate), s. */
  maxDwellSec: number | null;
  /** Fraction of in-band search time the tilt gate admitted, 0..1. */
  tiltOkFraction: number | null;
  rtslStartZ: number | null;
  landedAtZ: number | null;
  endReason: "terminal" | "budget" | "loop-cap";
  rthStartSec: number | null;
  simTimeSec: number;
}

function diagnose(seed: number): Row {
  const rt = new OpsRuntime(site, { seed, profile });
  rt.submit({ kind: "goto", target: { x: 40, y: -20, z: 20 }, speedMs: 5 });

  let prev = rt.state;
  let leftDock = false;
  let rthStartZ: number | null = null;
  let peakZ = 0;
  let searchStartZ: number | null = null;
  let minSearchErrorM: number | null = null;
  let peakSearchTiltDeg: number | null = null;
  let rtslStartZ: number | null = null;
  let landedAtZ: number | null = null;
  let endReason: "terminal" | "budget" | "loop-cap" = "loop-cap";
  let rthStartSec: number | null = null;
  let dwell = 0;
  let maxDwellSec: number | null = null;
  let searchT = 0;
  let tiltOkT = 0;

  for (let step = 0; step < 300_000; step++) {
    const t = rt.currentSnapshot.simTimeSec;
    if (t >= 20) {
      const ramp = Math.min(1, (t - 20) / 5);
      rt.injectWindOverride({ speedMs: gustMs * ramp, directionDeg: 225, turbulence: 1.5 });
    }
    const s = rt.tick();
    if (rt.state !== "DOCKED") leftDock = true;
    if (rthStartSec === null) {
      const rth = rt.log.find((e) => e.type === "OVERRIDE_RTH");
      if (rth !== undefined) rthStartSec = rth.tSim;
    }

    const horiz = Math.hypot(s.positionEnu.x - site.dockPosition.x, s.positionEnu.y - site.dockPosition.y);
    const tiltDeg = (Math.max(Math.abs(s.eulerRad.x), Math.abs(s.eulerRad.y)) * 180) / Math.PI;
    peakZ = Math.max(peakZ, s.positionEnu.z);

    if (rt.state === "RTH" && prev !== "RTH") rthStartZ = s.positionEnu.z;
    if (rt.state === "RTSL" && prev !== "RTSL") rtslStartZ = s.positionEnu.z;
    if (rt.state === "PL_SEARCH") {
      if (searchStartZ === null) searchStartZ = s.positionEnu.z;
      minSearchErrorM = minSearchErrorM === null ? horiz : Math.min(minSearchErrorM, horiz);
      peakSearchTiltDeg =
        peakSearchTiltDeg === null ? tiltDeg : Math.max(peakSearchTiltDeg, tiltDeg);
      if (s.positionEnu.z <= rt.dock.configValues.searchAltitudeM + 2) {
        searchT += 0.001;
        const tilt = Math.max(Math.abs(s.eulerRad.x), Math.abs(s.eulerRad.y));
        const tiltOk = tilt < rt.dock.lockTiltGateRad;
        if (tiltOk) tiltOkT += 0.001;
        if (horiz < lockRadiusM && tiltOk) {
          dwell += 0.001;
          maxDwellSec = maxDwellSec === null ? dwell : Math.max(maxDwellSec, dwell);
        } else {
          dwell = 0;
        }
      }
    }
    if (rt.state === "LAND_IN_PLACE" && prev !== "LAND_IN_PLACE") landedAtZ = s.positionEnu.z;
    prev = rt.state;

    if (leftDock && (rt.state === "DOCKED" || rt.state === "LANDED_SAFE_POINT")) {
      endReason = "terminal";
      break;
    }
    if (rthStartSec !== null && s.simTimeSec > rthStartSec + 180) {
      endReason = "budget";
      break;
    }
  }

  return {
    seed,
    outcome: rt.state,
    rthStartZ,
    peakZ,
    searchStartZ,
    minSearchErrorM,
    peakSearchTiltDeg,
    maxDwellSec,
    tiltOkFraction: searchT > 0 ? tiltOkT / searchT : null,
    rtslStartZ,
    landedAtZ,
    endReason,
    rthStartSec,
    simTimeSec: rt.currentSnapshot.simTimeSec,
  };
}

const fmt = (v: number | null, digits = 2): string =>
  v === null ? "-" : v.toFixed(digits);

const rows = seeds.map(diagnose);
const header = [
  "seed",
  "outcome",
  "RTH z",
  "peak z",
  "search z",
  "min err",
  "peak tilt",
  "dwell",
  "tilt ok",
  "RTSL z",
  "land z",
  "t(s)",
  "ended by",
];
console.log(header.join("\t"));
for (const r of rows) {
  console.log(
    [
      r.seed,
      r.outcome,
      fmt(r.rthStartZ, 1),
      fmt(r.peakZ, 1),
      fmt(r.searchStartZ, 1),
      fmt(r.minSearchErrorM),
      r.peakSearchTiltDeg === null ? "-" : `${r.peakSearchTiltDeg.toFixed(1)} deg`,
      r.maxDwellSec === null ? "-" : `${r.maxDwellSec.toFixed(2)} s`,
      r.tiltOkFraction === null ? "-" : `${(r.tiltOkFraction * 100).toFixed(0)}%`,
      fmt(r.rtslStartZ, 1),
      fmt(r.landedAtZ, 1),
      r.simTimeSec.toFixed(0),
      r.endReason,
    ].join("\t"),
  );
}
const searching = rows.filter((r) => r.minSearchErrorM !== null);
const inside = searching.filter((r) => r.minSearchErrorM! < lockRadiusM);
const locked = rows.filter((r) => r.outcome === "DOCKED");
console.log(
  `\ninside ${lockRadiusM} m radius at some point: ${inside.length}/${searching.length} searching seeds` +
    ` (${inside.map((r) => r.seed).join(", ")})`,
);
console.log(
  `docked: ${locked.length}/${rows.length} seeds` +
    (locked.length > 0 ? ` (${locked.map((r) => r.seed).join(", ")})` : ""),
);
const byReason = { terminal: 0, budget: 0, "loop-cap": 0 };
for (const r of rows) byReason[r.endReason]++;
console.log(
  `ended by: terminal=${byReason.terminal} budget=${byReason.budget} loop-cap=${byReason["loop-cap"]}`,
);
