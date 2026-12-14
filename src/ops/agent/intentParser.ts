/**
 * Rule-based intent parser (protocol §5.3): the zero-key voice/text path.
 * Covers named places from the site registry, explicit coordinates,
 * altitude changes (feet converted to metres), overrides, controller
 * switching (simulation control), and telemetry queries. Anything it
 * cannot resolve becomes a clarification or an unknown — never a guess.
 * Parsed commands still go through the safety gate.
 */

import type { SiteAirspaceConfig, Vec3 } from "../types/airspace";
import type { CommandSource, OpsCommand } from "../types/commands";
import type { ControllerProfileId } from "../engine/coreAdapter";
import type { OpsRuntime } from "../engine/opsRuntime";
import type { GateDecision } from "../types/gate";
import { distToZone } from "../engine/geometry";

/**
 * Standoff point for an NFZ: from the zone centre, step toward the dock
 * until the signed distance to the zone is >= `clearanceM`. Deterministic.
 */
function standoffPoint(
  centre: { x: number; y: number },
  zone: SiteAirspaceConfig["nfzs"][number],
  dock: { x: number; y: number },
  clearanceM = 10,
): { x: number; y: number } {
  let p = { ...centre };
  const dx = dock.x - centre.x;
  const dy = dock.y - centre.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return p;
  const ux = dx / len;
  const uy = dy / len;
  for (let i = 0; i < 400 && distToZone(p, zone) < clearanceM; i++) {
    p = { x: p.x + ux, y: p.y + uy };
  }
  return p;
}

export interface SitePlace {
  readonly id: string;
  readonly label: string;
  readonly aliases: readonly string[];
  /** Default destination. For NFZs this is a standoff point outside the
   * zone (10 m clear, nearest the dock) — "fly to the substation" means
   * inspect it, not enter it. */
  readonly point: Vec3;
  /** Zone centre, used only when the utterance says "inside". */
  readonly insidePoint?: Vec3;
}

/** Named-place registry built from the site config (protocol §3 site). */
export function buildSiteRegistry(site: SiteAirspaceConfig): readonly SitePlace[] {
  const taskZ = site.limits.taskAltitudeM;
  const places: SitePlace[] = [
    {
      id: "dock",
      label: "dock",
      aliases: ["dock", "home pad", "landing pad", "launch pad", "home base", "base"],
      point: { x: site.dockPosition.x, y: site.dockPosition.y, z: taskZ },
    },
    {
      id: "safe-landing-point",
      label: "safe landing point",
      aliases: ["safe landing point", "safe point", "slp", "amber pad", "yellow pad", "orange pad"],
      point: { x: site.safeLandingPoint.x, y: site.safeLandingPoint.y, z: taskZ },
    },
  ];
  for (const zone of site.nfzs) {
    // Shape-named aliases so natural phrasings ("fly to circle") resolve to
    // the zone a person sees in the scene.
    const shapeAliases =
      zone.shape.kind === "circle"
        ? ["circle", "the circle", "red circle", "tank", "the tank"]
        : ["rectangle", "the rectangle", "red box", "red rectangle", "box", "restricted area"];
    if (zone.shape.kind === "circle") {
      const centre = zone.shape.center;
      const so = standoffPoint(centre, zone, site.dockPosition);
      places.push({
        id: zone.id,
        label: zone.name,
        aliases: [zone.name.toLowerCase(), `${zone.name.toLowerCase()} nfz`, ...shapeAliases],
        point: { x: so.x, y: so.y, z: taskZ },
        insidePoint: { x: centre.x, y: centre.y, z: taskZ },
      });
    } else {
      const vs = zone.shape.vertices;
      const cx = vs.reduce((s, v) => s + v.x, 0) / vs.length;
      const cy = vs.reduce((s, v) => s + v.y, 0) / vs.length;
      const so = standoffPoint({ x: cx, y: cy }, zone, site.dockPosition);
      places.push({
        id: zone.id,
        label: zone.name,
        aliases: [zone.name.toLowerCase(), `${zone.name.toLowerCase()} nfz`, ...shapeAliases],
        point: { x: so.x, y: so.y, z: taskZ },
        insidePoint: { x: cx, y: cy, z: taskZ },
      });
    }
  }
  // North fence: midpoint of the geofence edge with the largest y.
  if (site.geofence !== null && site.geofence.shape.kind === "polygon") {
    const vs = site.geofence.shape.vertices;
    const maxY = Math.max(...vs.map((v) => v.y));
    const topEdge = vs.filter((v) => v.y === maxY);
    const midX = topEdge.reduce((s, v) => s + v.x, 0) / topEdge.length;
    places.push({
      id: "north-fence",
      label: "north fence",
      aliases: ["north fence", "fence north", "north perimeter", "top fence", "far fence"],
      point: { x: midX, y: maxY, z: taskZ },
    });
  }
  return places;
}

export type IntentResult =
  | { readonly kind: "command"; readonly command: OpsCommand; readonly matched: string }
  | { readonly kind: "telemetry" }
  | { readonly kind: "switch_controller"; readonly profile: ControllerProfileId }
  | { readonly kind: "clarify"; readonly question: string }
  | { readonly kind: "unknown"; readonly utterance: string };

export interface IntentContext {
  readonly registry: readonly SitePlace[];
  /** Current drone position for bare "climb to N" commands. */
  readonly currentPosition?: Vec3;
}

const FEET_TO_M = 0.3048;

function parseAltitudeM(text: string): number | null {
  const m = /\b(?:climb|ascend|rise|altitude of|at)(?:\s+to)?\s+(\d+(?:\.\d+)?)\s*(feet|ft|metres|meters|m)?\b/.exec(text);
  if (m === null) return null;
  const value = Number(m[1]);
  const unit = m[2] ?? "m";
  return unit === "feet" || unit === "ft" ? value * FEET_TO_M : value;
}

function findPlace(text: string, registry: readonly SitePlace[]): SitePlace | null {
  let best: SitePlace | null = null;
  let bestLen = -1;
  for (const place of registry) {
    for (const alias of place.aliases) {
      if (text.includes(alias) && alias.length > bestLen) {
        best = place;
        bestLen = alias.length;
      }
    }
  }
  return best;
}

export function parseIntent(utterance: string, ctx: IntentContext): IntentResult {
  const text = utterance.toLowerCase().trim();
  if (text.length === 0) return { kind: "unknown", utterance };

  const switchMatch = /\bswitch(?:\s+to)?\s+(?:the\s+)?(tuned|default|stock(?:[_\s-]zn)?)\b/.exec(text);
  if (switchMatch !== null) {
    return {
      kind: "switch_controller",
      profile: switchMatch[1]!.startsWith("tuned") ? "tuned" : "default",
    };
  }

  if (/\b(status|telemetry|report|where are you)\b/.test(text)) {
    return { kind: "telemetry" };
  }

  if (/\b(return|come back|go home|rth)\b/.test(text) && !/\b(safe landing point|safe point|slp)\b/.test(text)) {
    return { kind: "command", command: { kind: "override", action: "RTH" }, matched: "return" };
  }

  if (/\b(safe landing point|safe point|slp)\b/.test(text) && !/\b(go|fly|inspect|climb)\b/.test(text)) {
    return { kind: "command", command: { kind: "override", action: "RTSL" }, matched: "safe point" };
  }

  const place = findPlace(text, ctx.registry);
  const altM = parseAltitudeM(text);
  const coordMatch = /(?:go to|fly to|head to)\s+(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)/.exec(text);

  if (place !== null) {
    // "inside the substation" targets the centre (the gate will block it);
    // otherwise the standoff point outside the zone is the destination.
    const dest =
      /\binside\b/.test(text) && place.insidePoint !== undefined ? place.insidePoint : place.point;
    return {
      kind: "command",
      command: {
        kind: "goto",
        target: { x: dest.x, y: dest.y, z: altM ?? dest.z },
        speedMs: 5,
      },
      matched: place.label,
    };
  }
  if (coordMatch !== null) {
    return {
      kind: "command",
      command: {
        kind: "goto",
        target: {
          x: Number(coordMatch[1]),
          y: Number(coordMatch[2]),
          z: altM ?? 40,
        },
        speedMs: 5,
      },
      matched: "coordinates",
    };
  }
  if (altM !== null) {
    if (ctx.currentPosition === undefined) {
      return { kind: "clarify", question: "Climb where? I need a place or coordinates." };
    }
    return {
      kind: "command",
      command: {
        kind: "goto",
        target: { x: ctx.currentPosition.x, y: ctx.currentPosition.y, z: altM },
        speedMs: 5,
      },
      matched: "climb in place",
    };
  }
  if (/\b(return|come back|go home|rth)\b/.test(text)) {
    return { kind: "command", command: { kind: "override", action: "RTH" }, matched: "return" };
  }
  if (/\bhover\b/.test(text)) {
    return { kind: "command", command: { kind: "override", action: "HOVER" }, matched: "hover" };
  }
  if (/\bland\b/.test(text)) {
    return { kind: "command", command: { kind: "override", action: "LAND" }, matched: "land" };
  }
  if (/\b(go to|fly to|inspect|head to)\b/.test(text)) {
    const names = ctx.registry.map((p) => p.label).join(", ");
    return { kind: "clarify", question: `Where? Known places: ${names}.` };
  }
  return { kind: "unknown", utterance };
}

export type IntentExecution =
  | { readonly kind: "decision"; readonly decision: GateDecision }
  | { readonly kind: "telemetry"; readonly report: ReturnType<OpsRuntime["telemetryReport"]> }
  | { readonly kind: "switch_result"; readonly applied: boolean }
  | { readonly kind: "clarify"; readonly question: string }
  | { readonly kind: "unknown" };

/** Execute a parsed intent through the runtime (gate for drone commands). */
export function executeIntent(
  intent: IntentResult,
  runtime: OpsRuntime,
  source: CommandSource = "voice",
): IntentExecution {
  switch (intent.kind) {
    case "command":
      return { kind: "decision", decision: runtime.submitCommand(intent.command, source) };
    case "telemetry":
      return { kind: "telemetry", report: runtime.telemetryReport() };
    case "switch_controller":
      return { kind: "switch_result", applied: runtime.switchController(intent.profile) };
    case "clarify":
      return { kind: "clarify", question: intent.question };
    case "unknown":
      return { kind: "unknown" };
  }
}
