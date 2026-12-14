/**
 * THE safety gate (protocol §5.2): the single chokepoint every drone command
 * passes through — UI, voice, LLM tool calls, alarm payloads, presets.
 *
 * Evaluation order: schema → state validity (incl. dock placement) → active
 * failsafe → altitude/distance → target zone → route feasibility → energy.
 * Steps 4–7 all run so one bad command reports every violation at once.
 * Simulation-control tools (inject_fault, switch_controller) are NOT drone
 * commands and do not pass through here; they are logged by their callers
 * and switch_controller is restricted to while-docked by the runtime.
 *
 * All limits come from the site config (DESIGN-CHOICE, protocol §10).
 */

import { enforcedZones, type SiteAirspaceConfig, type Vec2, type Vec3 } from "../types/airspace";
import type { CommandSource, OpsCommand } from "../types/commands";
import type { GateDecision, GateCode, GtlOutsideFencePolicy } from "../types/gate";
import type { ActiveFailsafe } from "../types/failsafe";
import { checkEnergyFeasibility } from "./batteryAdapter";
import type { BatteryParams } from "../../core/disturbance/types";
import { distToZone, distPointSegment, inflatePolygon, pointInPolygon } from "./geometry";
import { routeNfz } from "./nfzRouter";
import { evaluateDockPlacement, zoneFeedMissing } from "./zones";

export interface GateContext {
  readonly site: SiteAirspaceConfig;
  readonly tSim: number;
  /** Drone position (ENU). */
  readonly position: Vec2;
  readonly flightState: string;
  readonly activeFailsafe: ActiveFailsafe | null;
  readonly socPct: number;
  /** Mean electrical power estimate for the energy check (W). */
  readonly cruisePowerW: number;
  readonly batteryParams: BatteryParams;
  readonly demoMultiplier: number;
  readonly knownMissionIds?: readonly string[];
}

export interface SafetyGateOptions {
  readonly gtlOutsideFencePolicy?: GtlOutsideFencePolicy;
  /** Target-to-NFZ margin (m) inside which a target is blocked. */
  readonly nfzTargetMarginM?: number;
  /** Tool-schema speed ceiling (m/s). */
  readonly maxSpeedMs?: number;
}

const GOTO_KEYS = new Set(["kind", "target", "speedMs"]);
const PATROL_KEYS = new Set(["kind", "missionId"]);
const OVERRIDE_KEYS = new Set(["kind", "action"]);
const OVERRIDE_ACTIONS = new Set(["RTH", "RTSL", "HOVER", "LAND"]);

export class SafetyGate {
  private readonly policy: GtlOutsideFencePolicy;
  private readonly nfzTargetMarginM: number;
  private readonly maxSpeedMs: number;

  constructor(options: SafetyGateOptions = {}) {
    this.policy = options.gtlOutsideFencePolicy ?? "reject";
    this.nfzTargetMarginM = options.nfzTargetMarginM ?? 4;
    this.maxSpeedMs = options.maxSpeedMs ?? 15;
  }

  evaluate(command: OpsCommand, source: CommandSource, ctx: GateContext): GateDecision {
    const violations: GateCode[] = [];
    const reasons: string[] = [];
    const blocked = (code: GateCode, reason: string): void => {
      if (!violations.includes(code)) violations.push(code);
      reasons.push(reason);
    };

    // 1. Schema.
    const schemaError = this.schemaError(command);
    if (schemaError !== null) {
      return this.decision(
        ["BLOCKED_SCHEMA_INVALID"],
        ["BLOCKED_SCHEMA_INVALID"],
        schemaError,
        source,
        ctx,
      );
    }

    let sanitized: OpsCommand = command;

    // 2. State validity.
    if (ctx.flightState === "LANDED_SAFE_POINT" && command.kind !== "override") {
      blocked("BLOCKED_STATE_INVALID", "flight has ended at the safe landing point");
    }
    if (ctx.flightState === "DOCKED" && command.kind === "goto") {
      if (zoneFeedMissing(ctx.site)) {
        blocked("BLOCKED_STATE_INVALID", "zone feed unavailable; takeoff refused (fail closed)");
      } else {
        const placement = evaluateDockPlacement(ctx.site);
        if (placement.dockOutsideGeofence) {
          blocked("BLOCKED_DOCK_OUTSIDE_GEOFENCE", "dock is outside the synced geofence");
        }
        if (placement.dockInNfz) {
          blocked("BLOCKED_DOCK_IN_NFZ", `dock is inside NFZ ${placement.dockInNfzName ?? ""}`.trim());
        }
      }
    }

    // 3. Active failsafe.
    const active = ctx.activeFailsafe;
    if (active !== null) {
      const isOverride = command.kind === "override";
      if (active.event === "CRITICAL_BATTERY") {
        if (!(isOverride && command.action === "LAND")) {
          blocked("BLOCKED_ACTIVE_HIGH_PRIORITY_FAILSAFE", "CRITICAL_BATTERY active: only LAND override passes");
        }
      } else if (active.event === "PRECISION_LANDING_TIMEOUT") {
        if (!(isOverride && (command.action === "RTSL" || command.action === "LAND"))) {
          blocked("BLOCKED_ACTIVE_HIGH_PRIORITY_FAILSAFE", "PRECISION_LANDING_TIMEOUT active: only RTSL/LAND pass");
        }
      }
    }

    // Patrol mission existence is a schema-level concern handled here so the
    // runtime never receives an unknown mission.
    if (command.kind === "patrol") {
      const known = ctx.knownMissionIds ?? [];
      if (!known.includes(command.missionId)) {
        blocked("BLOCKED_SCHEMA_INVALID", `unknown patrol mission ${command.missionId}`);
      }
    }

    const routeTarget: Vec2 | null =
      command.kind === "goto"
        ? { x: command.target.x, y: command.target.y }
        : command.kind === "override" && command.action === "RTH"
          ? ctx.site.dockPosition
          : command.kind === "override" && command.action === "RTSL"
            ? ctx.site.safeLandingPoint
            : null;

    // 4. Altitude / distance limits (goto only; collect all).
    if (command.kind === "goto") {
      const { limits } = ctx.site;
      if (command.target.z > limits.maxAltitudeM) {
        blocked("BLOCKED_ALTITUDE_LIMIT", `target altitude ${command.target.z} m exceeds limit ${limits.maxAltitudeM} m`);
      }
      const range = Math.hypot(command.target.x - ctx.site.dockPosition.x, command.target.y - ctx.site.dockPosition.y);
      if (range > limits.maxDistanceM) {
        blocked("BLOCKED_DISTANCE_LIMIT", `target ${range.toFixed(1)} m from dock exceeds limit ${limits.maxDistanceM} m`);
      }
    }

    // 5. Target zone checks (goto only).
    let warning = false;
    if (command.kind === "goto") {
      const { geofence, nfzs } = enforcedZones(ctx.site);
      for (const zone of nfzs) {
        if (distToZone({ x: command.target.x, y: command.target.y }, zone) < this.nfzTargetMarginM) {
          blocked("BLOCKED_TARGET_IN_NFZ", `target within ${this.nfzTargetMarginM} m of NFZ ${zone.name}`);
          break;
        }
      }
      if (geofence !== null && distToZone({ x: command.target.x, y: command.target.y }, geofence) > 0) {
        if (this.policy === "reject") {
          blocked("BLOCKED_TARGET_OUTSIDE_GEOFENCE", "target is outside the synced geofence");
        } else {
          const clamped = clampInsideGeofence(command.target, geofence.shape, 3);
          sanitized = { ...command, target: clamped };
          warning = true;
          reasons.push("target outside geofence: clamped to fence margin (accept_then_hover)");
        }
      }
    }

    // 6. Route feasibility.
    let routeLengthM = 0;
    if (routeTarget !== null) {
      const goal = sanitized.kind === "goto" ? { x: sanitized.target.x, y: sanitized.target.y } : routeTarget;
      const route = routeNfz(ctx.position, goal, ctx.site);
      if (!route.found) {
        blocked("BLOCKED_NO_ROUTE", "no NFZ-clear route to the target exists");
      } else {
        routeLengthM = route.lengthM;
      }
    }

    // 7. Energy feasibility (goto + overrides with a route).
    if (command.kind === "goto" && routeTarget !== null && violations.length === 0) {
      const speed = Math.min(command.speedMs, this.maxSpeedMs);
      const backLen = Math.hypot(
        (sanitized.kind === "goto" ? sanitized.target.x : routeTarget.x) - ctx.site.dockPosition.x,
        (sanitized.kind === "goto" ? sanitized.target.y : routeTarget.y) - ctx.site.dockPosition.y,
      );
      const feas = checkEnergyFeasibility({
        outboundLenM: routeLengthM,
        returnLenM: backLen,
        cruiseSpeedMs: speed,
        powerW: ctx.cruisePowerW,
        demoMultiplier: ctx.demoMultiplier,
        params: ctx.batteryParams,
        socPct: ctx.socPct,
        lowBatterySocPct: 30,
      });
      if (!feas.feasible) {
        blocked("BLOCKED_INSUFFICIENT_ENERGY", `projected SOC ${feas.socAfterPct.toFixed(1)}% below required ${feas.requiredSocPct}%`);
      }
    }

    if (violations.length > 0) {
      return this.decision(violations, violations, reasons.join("; "), source, ctx);
    }
    const code: GateCode = warning ? "APPROVED_WITH_WARNING" : "APPROVED";
    const approved: GateDecision = {
      allowed: true,
      code,
      violations: [],
      reason: warning ? reasons.join("; ") : "approved",
      sanitized,
      source,
      tSim: ctx.tSim,
    };
    return approved;
  }

  private decision(
    codes: readonly GateCode[],
    violations: readonly GateCode[],
    reason: string,
    source: CommandSource,
    ctx: GateContext,
    sanitized?: OpsCommand,
  ): GateDecision {
    return {
      allowed: false,
      code: codes[0]!,
      violations: [...violations],
      reason,
      ...(sanitized !== undefined ? { sanitized } : {}),
      source,
      tSim: ctx.tSim,
    };
  }

  private schemaError(command: OpsCommand): string | null {
    if (typeof command !== "object" || command === null) return "command is not an object";
    const keys = Object.keys(command);
    const kind = (command as { kind?: unknown }).kind;
    if (kind === "goto") {
      const cmd = command as Extract<OpsCommand, { kind: "goto" }>;
      for (const k of keys) if (!GOTO_KEYS.has(k)) return `unknown field ${k}`;
      const t = cmd.target as Vec3;
      if (typeof t !== "object" || t === null) return "goto.target missing";
      if (!Number.isFinite(t.x) || !Number.isFinite(t.y) || !Number.isFinite(t.z)) {
        return "goto target coordinates must be finite numbers";
      }
      if (t.z < 0) return "goto target altitude must be >= 0";
      if (!Number.isFinite(cmd.speedMs) || cmd.speedMs <= 0) return "goto speedMs must be positive and finite";
      if (cmd.speedMs > this.maxSpeedMs) return `goto speedMs ${cmd.speedMs} exceeds schema maximum ${this.maxSpeedMs}`;
      return null;
    }
    if (kind === "patrol") {
      const cmd = command as Extract<OpsCommand, { kind: "patrol" }>;
      for (const k of keys) if (!PATROL_KEYS.has(k)) return `unknown field ${k}`;
      if (typeof cmd.missionId !== "string" || cmd.missionId.length === 0) return "patrol.missionId must be a non-empty string";
      return null;
    }
    if (kind === "override") {
      const cmd = command as Extract<OpsCommand, { kind: "override" }>;
      for (const k of keys) if (!OVERRIDE_KEYS.has(k)) return `unknown field ${k}`;
      if (typeof cmd.action !== "string" || !OVERRIDE_ACTIONS.has(cmd.action)) {
        return `unknown override action ${String(cmd.action)}`;
      }
      return null;
    }
    return `unknown command kind ${String(kind)}`;
  }
}

/** Nearest point to `target` inside the geofence polygon shrunk by `margin`. */
export function clampInsideGeofence(
  target: Vec3,
  shape: SiteAirspaceConfig["geofence"] extends null ? never : NonNullable<SiteAirspaceConfig["geofence"]>["shape"],
  marginM: number,
): Vec3 {
  if (shape.kind !== "polygon") return target;
  const shrunk = inflatePolygon(shape.vertices, -marginM);
  const p: Vec2 = { x: target.x, y: target.y };
  if (pointInPolygon(p, shrunk)) return target;
  let best: Vec2 | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  const n = shrunk.length;
  for (let i = 0; i < n; i++) {
    const a = shrunk[i]!;
    const b = shrunk[(i + 1) % n]!;
    const d = distPointSegment(p, a, b);
    if (d < bestDist) {
      bestDist = d;
      // Closest point on segment ab to p.
      const abx = b.x - a.x;
      const aby = b.y - a.y;
      const len2 = abx * abx + aby * aby;
      const t = len2 > 0 ? Math.min(1, Math.max(0, ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2)) : 0;
      best = { x: a.x + t * abx, y: a.y + t * aby };
    }
  }
  return best === null ? target : { x: best.x, y: best.y, z: target.z };
}
