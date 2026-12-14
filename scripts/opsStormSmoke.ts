/**
 * Headless ops storm smoke run (Phase 1 exit check): flies the preset-3
 * shape — goto, gust ramp at t=20 s toward south-west, HIGH_WIND -> RTH ->
 * precision landing / RTSL — with no assertion about which landing story
 * occurs (that is decided by the Phase 3 calibration, protocol §8.1).
 *
 * Usage: npm run ops:smoke -- [seed] [gustMs] [profile]
 * Defaults: seed 1, gust 13.5 m/s (placeholder), profile "default".
 */
import { OpsRuntime } from "../src/ops/engine/opsRuntime";
import { defaultSiteAirspace } from "../src/ops/types/airspace";
import type { ControllerProfileId } from "../src/ops/engine/coreAdapter";

const seed = Number(process.argv[2] ?? 1);
const gustMs = Number(process.argv[3] ?? 13.5);
const profile = (process.argv[4] ?? "default") as ControllerProfileId;
if (profile !== "default" && profile !== "tuned") {
  throw new RangeError(`unknown profile ${profile} (expected default|tuned)`);
}

const rt = new OpsRuntime(defaultSiteAirspace(), { seed, profile });
rt.submit({ kind: "goto", target: { x: 40, y: -20, z: 20 }, speedMs: 5 });

const maxSteps = 300_000; // 300 s sim budget
let outcome = "TIMEOUT";
let leftDock = false;
for (let step = 0; step < maxSteps; step++) {
  const t = rt.currentSnapshot.simTimeSec;
  if (t >= 20) {
    const ramp = Math.min(1, (t - 20) / 5);
    rt.injectWindOverride({ speedMs: gustMs * ramp, directionDeg: 225, turbulence: 1.5 });
  }
  rt.tick();
  if (rt.state !== "DOCKED") leftDock = true;
  if (leftDock && (rt.state === "DOCKED" || rt.state === "LANDED_SAFE_POINT")) {
    outcome = rt.state;
    break;
  }
}

const snap = rt.currentSnapshot;
const counts: Record<string, number> = {};
for (const e of rt.log) counts[e.type] = (counts[e.type] ?? 0) + 1;
console.log(
  JSON.stringify(
    {
      seed,
      gustMs,
      profile,
      outcome,
      simTimeSec: snap.simTimeSec,
      finalPosition: snap.positionEnu,
      socPct: snap.socPct,
      events: counts,
    },
    null,
    2,
  ),
);
