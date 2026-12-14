/**
 * Storm-study mission runner (protocol §8): takeoff, patrol-leg goto, gust
 * ramp at t = 20 s toward south-west, HIGH_WIND → RTH → precision landing,
 * with the frozen crash classification and secondary metrics. Also the
 * audit/replay path (§6): a recorded run replays from its command log and
 * must reproduce the final state hash.
 */

import { OpsRuntime } from "../engine/opsRuntime";
import { distToZone } from "../engine/geometry";
import { opsBatteryParams } from "../engine/batteryAdapter";
import type { ControllerProfileId } from "../engine/coreAdapter";
import {
  AuditRecorder,
  combineFinalHash,
  type AuditExport,
} from "../engine/auditLog";
import type { SiteAirspaceConfig } from "../types/airspace";

export type StormOutcome = "DOCK" | "SAFE_POINT" | "TIMEOUT" | "CRASH";

export interface StormRunOptions {
  readonly seed: number;
  readonly gustMs: number;
  readonly profile: ControllerProfileId;
  readonly turbulenceSigma?: number;
  readonly budgetAfterRthSec?: number;
  readonly demoMultiplier?: number;
  readonly collectAudit?: boolean;
}

export interface StormRunResult {
  readonly seed: number;
  readonly gustMs: number;
  readonly profile: ControllerProfileId;
  readonly outcome: StormOutcome;
  readonly crashed: boolean;
  readonly survived: boolean;
  readonly dockLanding: boolean;
  readonly rtslFallback: boolean;
  readonly lockTimeSec: number | null;
  readonly peakSearchErrorM: number | null;
  readonly peakMotorSaturationPct: number;
  readonly energyUsedWh: number;
  readonly socAtTouchdownPct: number | null;
  readonly touchdownHorizontalSpeedMs: number | null;
  readonly touchdownVerticalSpeedMs: number | null;
  readonly touchdownTiltDeg: number | null;
  readonly minNfzClearanceM: number;
  readonly geofenceBreach: boolean;
  readonly simTimeSec: number;
  readonly stepsExecuted: number;
  readonly events: readonly string[];
  readonly audit?: AuditExport;
}

const TERMINAL_DESCENT_STATES = new Set(["PL_DESCENT", "LAND_IN_PLACE"]);

function tiltRad(roll: number, pitch: number): number {
  return Math.acos(Math.min(1, Math.max(-1, Math.cos(roll) * Math.cos(pitch))));
}

export function runStormMission(site: SiteAirspaceConfig, options: StormRunOptions): StormRunResult {
  const turbulence = options.turbulenceSigma ?? 1.5;
  const budgetAfterRth = options.budgetAfterRthSec ?? 180; // protocol §8.2 (amended)
  const demoMultiplier = options.demoMultiplier ?? 1;
  const rt = new OpsRuntime(site, { seed: options.seed, profile: options.profile, demoMultiplier });
  rt.submitCommand({ kind: "goto", target: { x: 40, y: -20, z: 20 }, speedMs: 5 }, "preset");

  const packWh = opsBatteryParams(demoMultiplier).capacityAh * 22.2 * demoMultiplier;
  let crashed = false;
  let touchdownCaptured = false;
  let socAtTouchdown: number | null = null;
  let touchdownHorizSpeed: number | null = null;
  let touchdownVertSpeed: number | null = null;
  let touchdownTilt: number | null = null;
  let minClearance = Number.POSITIVE_INFINITY;
  let geofenceBreach = false;
  let peakSaturation = 0;
  let peakSearchErr: number | null = null;
  let leftDock = false;
  let rthTime: number | null = null;
  let steps = 0;
  let ticksExecuted = 0;
  const maxSteps = 300_000;

  for (steps = 0; steps < maxSteps; steps++) {
    ticksExecuted++;
    const t = rt.currentSnapshot.simTimeSec;
    if (t >= 20) {
      const ramp = Math.min(1, (t - 20) / 5);
      rt.injectWindOverride({ speedMs: options.gustMs * ramp, directionDeg: 225, turbulence });
    }
    const snap = rt.tick();
    if (rt.state !== "DOCKED") leftDock = true;

    const tilt = tiltRad(snap.eulerRad.x, snap.eulerRad.y);
    if (tilt > (60 * Math.PI) / 180) crashed = true;

    if (snap.contacted && !touchdownCaptured) {
      const horizSpeed = Math.hypot(snap.velocityEnu.x, snap.velocityEnu.y);
      if (TERMINAL_DESCENT_STATES.has(rt.state)) {
        touchdownCaptured = true;
        socAtTouchdown = snap.socPct;
        touchdownHorizSpeed = horizSpeed;
        touchdownVertSpeed = Math.abs(snap.velocityEnu.z);
        touchdownTilt = (tilt * 180) / Math.PI;
        if (
          horizSpeed > 1 ||
          Math.abs(snap.velocityEnu.z) > 1.5 ||
          tilt > (20 * Math.PI) / 180
        ) {
          crashed = true;
        }
      } else if (rt.state !== "LANDED_SAFE_POINT" && rt.state !== "DOCK_CLOSING" && rt.state !== "DOCKED") {
        crashed = true;
      }
    }

    if (steps % 5 === 0) {
      const p = { x: snap.positionEnu.x, y: snap.positionEnu.y };
      for (const zone of site.nfzs) {
        if (zone.synced) minClearance = Math.min(minClearance, distToZone(p, zone));
      }
      if (site.geofence !== null && site.geofence.synced && distToZone(p, site.geofence) > 0) {
        geofenceBreach = true;
      }
      peakSaturation = Math.max(peakSaturation, snap.motorSaturationPct);
      if (rt.state === "PL_SEARCH") {
        const err = Math.hypot(p.x - site.dockPosition.x, p.y - site.dockPosition.y);
        peakSearchErr = peakSearchErr === null ? err : Math.max(peakSearchErr, err);
      }
    }

    if (rthTime === null) {
      const rth = rt.log.find((e) => e.type === "OVERRIDE_RTH");
      if (rth !== undefined) rthTime = rth.tSim;
    }
    if (leftDock && (rt.state === "DOCKED" || rt.state === "LANDED_SAFE_POINT")) break;
    if (rthTime !== null && snap.simTimeSec > rthTime + budgetAfterRth) break;
  }

  const types = rt.log.map((e) => e.type);
  const searchStart = rt.log.find((e) => e.type === "PL_SEARCH_START");
  const lock = rt.log.find((e) => e.type === "PL_LOCK_DESCENT");
  const lockTimeSec =
    searchStart !== undefined && lock !== undefined ? lock.tSim - searchStart.tSim : null;
  const finalState = rt.state;
  const outcome: StormOutcome = crashed
    ? "CRASH"
    : finalState === "DOCKED"
      ? "DOCK"
      : finalState === "LANDED_SAFE_POINT"
        ? "SAFE_POINT"
        : "TIMEOUT";
  const socEnd = rt.currentSnapshot.socPct;

  const result: StormRunResult = {
    seed: options.seed,
    gustMs: options.gustMs,
    profile: options.profile,
    outcome,
    crashed,
    survived: !crashed,
    dockLanding: outcome === "DOCK",
    rtslFallback: types.includes("OVERRIDE_RTSL"),
    lockTimeSec,
    peakSearchErrorM: peakSearchErr,
    peakMotorSaturationPct: peakSaturation,
    energyUsedWh: ((100 - socEnd) / 100) * packWh,
    socAtTouchdownPct: socAtTouchdown,
    touchdownHorizontalSpeedMs: touchdownHorizSpeed,
    touchdownVerticalSpeedMs: touchdownVertSpeed,
    touchdownTiltDeg: touchdownTilt,
    minNfzClearanceM: Number.isFinite(minClearance) ? minClearance : 0,
    geofenceBreach,
    simTimeSec: rt.currentSnapshot.simTimeSec,
    stepsExecuted: ticksExecuted,
    events: types,
  };

  if (options.collectAudit === true) {
    const recorder = new AuditRecorder(options.seed, {
      gustMs: options.gustMs,
      profile: options.profile,
      turbulenceSigma: turbulence,
      budgetAfterRthSec: budgetAfterRth,
      demoMultiplier,
      stepsExecuted: result.stepsExecuted,
    }, options.profile);
    for (const e of rt.log) {
      recorder.record(e.tSim, e.type, "preset");
    }
    const finalStateHash = combineFinalHash(rt.sampledStateHash, types);
    return { ...result, audit: recorder.export(rt.commandLog, finalStateHash) };
  }
  return result;
}

export interface ReplayCheck {
  readonly matches: boolean;
  readonly expectedFinalStateHash: string;
  readonly actualFinalStateHash: string;
}

/**
 * Replay a recorded storm audit: fresh runtime, recorded commands submitted
 * at their recorded sim times, same deterministic wind schedule. Must
 * reproduce the final state hash (same JS engine only, protocol §6.2).
 */
export function replayStormAudit(exp: AuditExport, site: SiteAirspaceConfig): ReplayCheck {
  const config = exp.config as {
    gustMs: number;
    profile: ControllerProfileId;
    turbulenceSigma?: number;
    budgetAfterRthSec?: number;
    demoMultiplier?: number;
    stepsExecuted: number;
  };
  const rt = new OpsRuntime(site, {
    seed: exp.seed,
    profile: config.profile,
    demoMultiplier: config.demoMultiplier ?? 1,
  });
  const turbulence = config.turbulenceSigma ?? 1.5;
  let commandIdx = 0;
  for (let step = 0; step < config.stepsExecuted; step++) {
    const t = rt.currentSnapshot.simTimeSec;
    while (commandIdx < exp.commands.length && exp.commands[commandIdx]!.tSim <= t + 1e-9) {
      const recorded = exp.commands[commandIdx]!;
      rt.submitCommand(recorded.command, recorded.source);
      commandIdx++;
    }
    if (t >= 20) {
      const ramp = Math.min(1, (t - 20) / 5);
      rt.injectWindOverride({ speedMs: config.gustMs * ramp, directionDeg: 225, turbulence });
    }
    rt.tick();
  }
  const actual = combineFinalHash(rt.sampledStateHash, rt.log.map((e) => e.type));
  return {
    matches: actual === exp.finalStateHash,
    expectedFinalStateHash: exp.finalStateHash,
    actualFinalStateHash: actual,
  };
}
