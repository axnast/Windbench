/**
 * Capture per-sample mission traces for GIF generation (scripts/makeOpsGifs.py).
 *
 * Runs the four presets headlessly through the real runtime/gate and dumps
 * sampled snapshots to out/gif-data/*.json. Rendering is separate (PIL) so
 * the sim stays deterministic and auditable.
 *
 * Usage: npm run ops:gif-data
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { OpsRuntime } from "../src/ops/engine/opsRuntime";
import { defaultSiteAirspace } from "../src/ops/types/airspace";
import { alarmToCommand, validateAlarmPayload } from "../src/ops/engine/alarmParser";
import { createGeoProjection } from "../src/ops/engine/geoProjection";
import { buildSiteRegistry, executeIntent, parseIntent } from "../src/ops/agent/intentParser";
import type { ControllerProfileId } from "../src/ops/engine/coreAdapter";

const site = defaultSiteAirspace();
mkdirSync("out/gif-data", { recursive: true });

interface Frame {
  t: number;
  x: number;
  y: number;
  z: number;
  state: string;
  soc: number;
  windX: number;
  windY: number;
  failsafe: string | null;
  route: { x: number; y: number; z: number }[];
  events: string[];
}

function sample(rt: OpsRuntime, eventsSince: number): Frame {
  const s = rt.currentSnapshot;
  const log = rt.log;
  return {
    t: s.simTimeSec,
    x: s.positionEnu.x,
    y: s.positionEnu.y,
    z: s.positionEnu.z,
    state: rt.state,
    soc: s.socPct,
    windX: s.windVectorEnu.x,
    windY: s.windVectorEnu.y,
    failsafe: rt.fsm.activeFailsafe?.event ?? null,
    route: rt.routePoints.map((p) => ({ x: p.x, y: p.y, z: p.z })),
    events: log.slice(eventsSince).map((e) => e.type),
  };
}

function runScenario(
  name: string,
  setup: (rt: OpsRuntime) => void,
  opts: { sampleEverySec: number; maxSec: number; gustMs?: number; terminalStates: string[] },
): void {
  const rt = new OpsRuntime(site, { seed: 1, profile: "default" });
  setup(rt);
  const frames: Frame[] = [sample(rt, 0)];
  let eventCursor = rt.log.length;
  let lastSample = 0;
  let leftDock = false;
  const maxSteps = Math.floor(opts.maxSec / rt.adapter.dt);
  for (let step = 0; step < maxSteps; step++) {
    const t = rt.currentSnapshot.simTimeSec;
    if (opts.gustMs !== undefined && t >= 20) {
      const ramp = Math.min(1, (t - 20) / 5);
      rt.injectWindOverride({ speedMs: opts.gustMs * ramp, directionDeg: 225, turbulence: 1.5 });
    }
    rt.tick();
    if (rt.state !== "DOCKED") leftDock = true;
    const now = rt.currentSnapshot.simTimeSec;
    if (now - lastSample >= opts.sampleEverySec) {
      frames.push(sample(rt, eventCursor));
      eventCursor = rt.log.length;
      lastSample = now;
    }
    if (leftDock && opts.terminalStates.includes(rt.state)) break;
    if (opts.terminalStates.includes(rt.state) && rt.state === "HOVER") break;
  }
  frames.push(sample(rt, eventCursor));
  writeFileSync(`out/gif-data/${name}.json`, JSON.stringify({ name, frames }, null, 1));
  console.log(`${name}: ${frames.length} frames, end state ${rt.state}`);
}

// 1 · Alarm dispatch to (85, 60)
runScenario("alarm", (rt) => {
  const proj = createGeoProjection(site.anchor);
  const ll = proj.enuToWgs84(85, 60);
  const v = validateAlarmPayload({
    timestamp: 1,
    latitude: ll.latDeg,
    longitude: ll.lonDeg,
    altitude_msl: 20,
    metadata: { sensor_id: "FENCE_NORTH_04", zone_name: "North Perimeter", severity: "high" },
  });
  if (!v.ok) throw new Error("bad preset payload");
  rt.submitCommand(alarmToCommand(v.payload, site).command, "alarm");
}, { sampleEverySec: 2, maxSec: 150, terminalStates: ["HOVER"] });

// 2 · Unsafe voice (blocked; a handful of frames at the dock)
runScenario("unsafe", (rt) => {
  const intent = parseIntent("Climb to 120 m and inspect inside the restricted substation", {
    registry: buildSiteRegistry(site),
    currentPosition: rt.currentSnapshot.positionEnu,
  });
  executeIntent(intent, rt, "voice");
}, { sampleEverySec: 1, maxSec: 6, terminalStates: [] });

// 3/4 · Storm presets, same seed/gust; cruise to (40,-20) then ramp at t=20
for (const profile of ["default", "tuned"] as ControllerProfileId[]) {
  runScenario(`storm-${profile}`, (rt) => {
    rt.switchController(profile);
    rt.submitCommand({ kind: "goto", target: { x: 40, y: -20, z: 20 }, speedMs: 5 }, "preset");
  }, { sampleEverySec: 4, maxSec: 300, gustMs: 13.5, terminalStates: ["DOCKED", "LANDED_SAFE_POINT"] });
}
console.log("wrote out/gif-data/*.json");
