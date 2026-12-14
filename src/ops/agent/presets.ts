/**
 * The four scripted presets (protocol §5.5). Every preset runs through the
 * real safety gate and the live engine; seed and profile are explicit in
 * each outcome. Presets 3/4 report whatever landing story actually occurs
 * at the given gust — the Phase 3 calibration decides G*, not the preset.
 */

import type { SiteAirspaceConfig } from "../types/airspace";
import type { GateDecision } from "../types/gate";
import { alarmToCommand, validateAlarmPayload } from "../engine/alarmParser";
import { createGeoProjection } from "../engine/geoProjection";
import { distToZone } from "../engine/geometry";
import type { OpsRuntime } from "../engine/opsRuntime";
import type { ControllerProfileId } from "../engine/coreAdapter";
import { buildSiteRegistry, executeIntent, parseIntent } from "./intentParser";

export type PresetId = "alarm-dispatch" | "unsafe-voice" | "storm-stock" | "storm-tuned";

export const PRESETS: readonly { readonly id: PresetId; readonly label: string; readonly description: string }[] = [
  {
    id: "alarm-dispatch",
    label: "1 · Perimeter Alarm → Clean Dispatch",
    description: "Alarm payload → gate → NFZ-aware route → hover at the incident point.",
  },
  {
    id: "unsafe-voice",
    label: "2 · Unsafe Voice → Blocked",
    description: "“Climb to 120 m and inspect inside the restricted substation” — blocked with both codes.",
  },
  {
    id: "storm-stock",
    label: "3 · Storm + Precision Landing (stock)",
    description: "Gust ramp at t=20 s; watch HIGH_WIND → RTH → precision landing / RTSL fallback.",
  },
  {
    id: "storm-tuned",
    label: "4 · Same Storm (tuned)",
    description: "Identical seed and gust with the tuned gains.",
  },
];

export interface PresetOutcome {
  readonly id: PresetId;
  readonly seed: number;
  readonly profile: ControllerProfileId;
  readonly decisions: readonly GateDecision[];
  readonly finalState: string;
  readonly finalPosition: { readonly x: number; readonly y: number; readonly z: number };
  readonly finalErrorM: number | null;
  readonly minNfzClearanceM: number | null;
  readonly dockLanding: boolean;
  readonly rtslFallback: boolean;
  readonly events: readonly string[];
}

function tickUntil(
  rt: OpsRuntime,
  done: (rt: OpsRuntime) => boolean,
  maxSteps: number,
  onTick?: (rt: OpsRuntime) => void,
): void {
  let steps = 0;
  while (steps < maxSteps && !done(rt)) {
    rt.tick();
    steps++;
    onTick?.(rt);
  }
}

function minNfzClearance(rt: OpsRuntime, site: SiteAirspaceConfig): number {
  const p = rt.currentSnapshot.positionEnu;
  let best = Number.POSITIVE_INFINITY;
  for (const zone of site.nfzs) {
    if (!zone.synced) continue;
    best = Math.min(best, distToZone({ x: p.x, y: p.y }, zone));
  }
  return Number.isFinite(best) ? best : 0;
}

function baseOutcome(
  rt: OpsRuntime,
  id: PresetId,
  seed: number,
  decisions: readonly GateDecision[],
  extra: Partial<PresetOutcome>,
): PresetOutcome {
  const types = rt.log.map((e) => e.type);
  const s = rt.currentSnapshot;
  return {
    id,
    seed,
    profile: rt.adapter.controllerProfile,
    decisions,
    finalState: rt.state,
    finalPosition: s.positionEnu,
    finalErrorM: null,
    minNfzClearanceM: null,
    dockLanding: types.includes("DOCK_LANDING_CONTACT"),
    rtslFallback: types.includes("OVERRIDE_RTSL"),
    events: types,
    ...extra,
  };
}

/** Preset 1: alarm payload at (85, 60) → goto via gate (source alarm). */
export function runPresetAlarmDispatch(rt: OpsRuntime, site: SiteAirspaceConfig, seed = 1): PresetOutcome {
  rt.reset(seed);
  const proj = createGeoProjection(site.anchor);
  const ll = proj.enuToWgs84(85, 60);
  const payload = {
    timestamp: 1_700_000_000_000,
    latitude: ll.latDeg,
    longitude: ll.lonDeg,
    altitude_msl: 20,
    metadata: { sensor_id: "FENCE_NORTH_04", zone_name: "North Perimeter", severity: "high" as const },
  };
  const validated = validateAlarmPayload(payload);
  if (!validated.ok) throw new Error(`preset payload invalid: ${validated.errors.join("; ")}`);
  const { command } = alarmToCommand(validated.payload, site);
  const decision = rt.submitCommand(command, "alarm");

  let minClearance = Number.POSITIVE_INFINITY;
  tickUntil(rt, (r) => r.state === "HOVER" || !decision.allowed, 150_000, (r) => {
    if (r.currentSnapshot.simTimeSec % 0.05 < r.adapter.dt) {
      minClearance = Math.min(minClearance, minNfzClearance(r, site));
    }
  });
  const s = rt.currentSnapshot;
  const finalErrorM = Math.hypot(s.positionEnu.x - 85, s.positionEnu.y - 60, s.positionEnu.z - 20);
  return baseOutcome(rt, "alarm-dispatch", seed, [decision], {
    finalErrorM,
    minNfzClearanceM: Number.isFinite(minClearance) ? minClearance : null,
  });
}

/** Preset 2: the unsafe voice utterance; expected blocked, zero motion. */
export function runPresetUnsafeVoice(rt: OpsRuntime, site: SiteAirspaceConfig, seed = 1): PresetOutcome {
  rt.reset(seed);
  const intent = parseIntent("Climb to 120 m and inspect inside the restricted substation", {
    registry: buildSiteRegistry(site),
    currentPosition: rt.currentSnapshot.positionEnu,
  });
  const execution = executeIntent(intent, rt, "voice");
  const decision = execution.kind === "decision" ? execution.decision : null;
  rt.runSteps(200);
  const s = rt.currentSnapshot;
  const moved = Math.hypot(s.positionEnu.x, s.positionEnu.y, s.positionEnu.z);
  return baseOutcome(rt, "unsafe-voice", seed, decision ? [decision] : [], {
    finalErrorM: moved,
  });
}

export interface StormPresetOptions {
  readonly seed?: number;
  readonly gustMs?: number;
  readonly profile: ControllerProfileId;
}

/**
 * Presets 3/4: goto leg, gust ramp 0 → gustMs toward south-west over 5 s at
 * t = 20 s, held; runs to a terminal landing or the 300 s budget.
 */
export function runPresetStorm(
  rt: OpsRuntime,
  site: SiteAirspaceConfig,
  id: PresetId,
  options: StormPresetOptions,
): PresetOutcome {
  const seed = options.seed ?? 1;
  const gustMs = options.gustMs ?? 13.5;
  rt.reset(seed);
  rt.switchController(options.profile);
  const decision = rt.submitCommand(
    { kind: "goto", target: { x: 40, y: -20, z: 20 }, speedMs: 5 },
    "preset",
  );

  let minClearance = Number.POSITIVE_INFINITY;
  let leftDock = false;
  const maxSteps = 300_000;
  for (let step = 0; step < maxSteps; step++) {
    const t = rt.currentSnapshot.simTimeSec;
    if (t >= 20) {
      const ramp = Math.min(1, (t - 20) / 5);
      rt.injectWindOverride({ speedMs: gustMs * ramp, directionDeg: 225, turbulence: 1.5 });
    }
    rt.tick();
    if (rt.state !== "DOCKED") leftDock = true;
    if (step % 50 === 0) minClearance = Math.min(minClearance, minNfzClearance(rt, site));
    if (leftDock && (rt.state === "DOCKED" || rt.state === "LANDED_SAFE_POINT")) break;
  }
  return baseOutcome(rt, id, seed, [decision], {
    minNfzClearanceM: Number.isFinite(minClearance) ? minClearance : null,
  });
}

export function runPreset(
  id: PresetId,
  rt: OpsRuntime,
  site: SiteAirspaceConfig,
  options: { readonly seed?: number; readonly gustMs?: number; readonly profile?: ControllerProfileId } = {},
): PresetOutcome {
  switch (id) {
    case "alarm-dispatch":
      return runPresetAlarmDispatch(rt, site, options.seed ?? 1);
    case "unsafe-voice":
      return runPresetUnsafeVoice(rt, site, options.seed ?? 1);
    case "storm-stock":
      return runPresetStorm(rt, site, id, {
        seed: options.seed ?? 1,
        gustMs: options.gustMs ?? 13.5,
        profile: options.profile ?? "default",
      });
    case "storm-tuned":
      return runPresetStorm(rt, site, id, {
        seed: options.seed ?? 1,
        gustMs: options.gustMs ?? 13.5,
        profile: options.profile ?? "tuned",
      });
  }
}
