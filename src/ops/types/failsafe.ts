/**
 * Failsafe types. Pure data.
 *
 * Events, ranges and defaults are DESIGN-CHOICE (docs/v1.5-ops-protocol.md
 * §4.6, §10) — unverified against any vendor documentation.
 */

export type FailsafeEventId =
  | "CRITICAL_BATTERY"
  | "PRECISION_LANDING_TIMEOUT"
  | "LOW_BATTERY"
  | "HIGH_WIND_SPEED"
  | "HEAVY_RAINFALL"
  | "RC_LINK_LOSS"
  | "DRONE_LTE_LINK_LOSS"
  | "GCS_LINK_LOSS";

export type FailsafeAction = "RTH" | "RTSL" | "HOVER" | "LAND" | "NO_ACTION";

export interface FailsafeRule {
  readonly event: FailsafeEventId;
  /** Lower number = higher priority. */
  readonly priority: number;
  readonly allowedActions: readonly FailsafeAction[];
  readonly defaultAction: FailsafeAction;
}

/** Protocol §4.6 table, verbatim. All DESIGN-CHOICE. */
export const FAILSAFE_TABLE: readonly FailsafeRule[] = [
  { event: "CRITICAL_BATTERY", priority: 1, allowedActions: ["LAND"], defaultAction: "LAND" },
  { event: "PRECISION_LANDING_TIMEOUT", priority: 2, allowedActions: ["RTSL"], defaultAction: "RTSL" },
  { event: "LOW_BATTERY", priority: 3, allowedActions: ["RTH", "RTSL", "LAND"], defaultAction: "RTH" },
  { event: "HIGH_WIND_SPEED", priority: 4, allowedActions: ["RTH", "RTSL", "NO_ACTION"], defaultAction: "RTH" },
  { event: "HEAVY_RAINFALL", priority: 5, allowedActions: ["RTH", "RTSL", "NO_ACTION"], defaultAction: "RTH" },
  { event: "RC_LINK_LOSS", priority: 6, allowedActions: ["RTSL", "HOVER", "LAND"], defaultAction: "RTSL" },
  { event: "DRONE_LTE_LINK_LOSS", priority: 7, allowedActions: ["RTH", "RTSL", "HOVER", "NO_ACTION"], defaultAction: "RTSL" },
  { event: "GCS_LINK_LOSS", priority: 8, allowedActions: ["RTH", "RTSL", "LAND", "HOVER", "NO_ACTION"], defaultAction: "RTSL" },
];

export function failsafeRule(event: FailsafeEventId): FailsafeRule {
  const rule = FAILSAFE_TABLE.find((r) => r.event === event);
  if (rule === undefined) throw new RangeError(`unknown failsafe event ${event}`);
  return rule;
}

export interface FailsafeThresholds {
  readonly criticalBatterySocPct: number;
  readonly lowBatterySocPct: number;
  readonly highWindSpeedMs: number;
  /** Low-pass time constant for the wind estimate (s). */
  readonly windFilterTimeConstantSec: number;
  /** Link-loss wait before the event fires (s). */
  readonly linkWaitTimeSec: number;
  /** Precision-landing search budget (s); owned by the dock controller too. */
  readonly precisionLandingTimeoutSec: number;
}

/** DESIGN-CHOICE defaults (protocol §4.6). */
export const DEFAULT_FAILSAFE_THRESHOLDS: FailsafeThresholds = {
  criticalBatterySocPct: 12,
  lowBatterySocPct: 30,
  highWindSpeedMs: 12,
  windFilterTimeConstantSec: 1,
  linkWaitTimeSec: 5,
  precisionLandingTimeoutSec: 8,
};

export interface FailsafeInput {
  readonly dt: number;
  readonly socPct: number;
  /** Raw (unfiltered) wind speed at the drone (m/s). */
  readonly windSpeedMs: number;
  readonly rainFault: boolean;
  readonly rcLinkDown: boolean;
  readonly lteLinkDown: boolean;
  readonly gcsLinkDown: boolean;
  /** LTE suppression rule input (protocol §4.6 row 7). */
  readonly prioritizeMission: boolean;
  readonly rcLinkHealthy: boolean;
  /** True while a flight is active (takeoff done, not yet landed). */
  readonly flightActive: boolean;
  /** Seconds in precision-landing search, or null when not searching. */
  readonly plSearchSec: number | null;
}

export interface ActiveFailsafe {
  readonly event: FailsafeEventId;
  readonly priority: number;
  readonly action: FailsafeAction;
}

export interface FailsafeUpdate {
  readonly active: ActiveFailsafe | null;
  /** Fired / preempted / suppressed / recovered codes, in emission order. */
  readonly events: readonly string[];
  /** Low-pass filtered wind speed (the labelled "wind estimate"). */
  readonly windFilteredMs: number;
}
