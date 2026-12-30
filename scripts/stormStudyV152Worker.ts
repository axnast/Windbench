/**
 * v1.5.2 held-out worker: runs one slice of seeds for both profiles and
 * prints a JSON array of StormRunResult to stdout. Spawned by
 * stormStudyV152.ts; not meant to be run by hand.
 *
 * Usage: tsx scripts/stormStudyV152Worker.ts <seedStart> <seedEnd> <gustMs>
 */
import { runStormMission, type StormRunResult } from "../src/ops/study/stormStudy";
import { defaultSiteAirspace } from "../src/ops/types/airspace";

const seedStart = Number(process.argv[2]);
const seedEnd = Number(process.argv[3]);
const gustMs = Number(process.argv[4]);
const site = defaultSiteAirspace();
const profiles = ["default", "tuned"] as const;

const out: StormRunResult[] = [];
for (let seed = seedStart; seed <= seedEnd; seed++) {
  for (const profile of profiles) {
    out.push(runStormMission(site, { seed, gustMs, profile }));
  }
}
process.stdout.write(JSON.stringify(out));
