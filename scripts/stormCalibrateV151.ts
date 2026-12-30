/**
 * v1.5.1 calibration (protocol §4, frozen 2026-12-30): the v1.5 §8.1 rule
 * re-applied after the F1/F2 fixes, on dev seeds 1-5 only.
 *
 * Sweep gust speed over {9, 10.5, 12, 13.5, 15} m/s for both profiles.
 * G* = highest speed where both profiles stay airborne with no crash on all
 * 5 dev seeds (survivability only, never landing outcome).
 *
 * Usage: npm run storm:calibrate:v151
 * Writes out/storm-calibration-v151.json.
 */
import { writeFileSync } from "node:fs";
import { runStormMission } from "../src/ops/study/stormStudy";
import { defaultSiteAirspace } from "../src/ops/types/airspace";
import type { ControllerProfileId } from "../src/ops/engine/coreAdapter";

const GUSTS = [9, 10.5, 12, 13.5, 15];
const PROFILES: ControllerProfileId[] = ["default", "tuned"];
const SEEDS = [1, 2, 3, 4, 5];
const site = defaultSiteAirspace();

interface CalRow {
  gustMs: number;
  profile: ControllerProfileId;
  seed: number;
  outcome: string;
  crashed: boolean;
  survived: boolean;
  dockLanding: boolean;
  touchdownTiltDeg: number | null;
}

const rows: CalRow[] = [];
for (const gustMs of GUSTS) {
  for (const profile of PROFILES) {
    for (const seed of SEEDS) {
      const r = runStormMission(site, { seed, gustMs, profile });
      rows.push({
        gustMs,
        profile,
        seed,
        outcome: r.outcome,
        crashed: r.crashed,
        survived: r.survived,
        dockLanding: r.dockLanding,
        touchdownTiltDeg: r.touchdownTiltDeg,
      });
      console.log(
        `gust=${gustMs} profile=${profile} seed=${seed} outcome=${r.outcome} survived=${r.survived} tilt=${r.touchdownTiltDeg?.toFixed(1) ?? "-"}`,
      );
    }
  }
}

let gStar: number | null = null;
for (const gustMs of GUSTS) {
  const all = rows.filter((r) => r.gustMs === gustMs);
  const bothSurviveAll = PROFILES.every((p) =>
    SEEDS.every((s) => all.find((r) => r.profile === p && r.seed === s)?.survived === true),
  );
  console.log(`gust ${gustMs}: both profiles survive all seeds = ${bothSurviveAll}`);
  if (bothSurviveAll) gStar = gustMs;
}
if (gStar === null) {
  writeFileSync(
    "out/storm-calibration-v151.json",
    JSON.stringify({ gusts: GUSTS, seeds: SEEDS, gStar: null, rows }, null, 2),
  );
  throw new Error("no gust level satisfies the calibration rule (protocol §4: stop, do not choose by hand)");
}

const outPath = "out/storm-calibration-v151.json";
writeFileSync(outPath, JSON.stringify({ gusts: GUSTS, seeds: SEEDS, gStar, rows }, null, 2));
console.log(`G* = ${gStar} m/s — wrote ${outPath}`);
