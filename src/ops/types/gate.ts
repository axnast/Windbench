/**
 * Safety-gate decision types (protocol §5.1). Pure data.
 */

import type { ActiveFailsafe } from "./failsafe";
import type { CommandSource, OpsCommand } from "./commands";

export type GateCode =
  | "APPROVED"
  | "APPROVED_WITH_WARNING"
  | "BLOCKED_SCHEMA_INVALID"
  | "BLOCKED_STATE_INVALID"
  | "BLOCKED_ACTIVE_HIGH_PRIORITY_FAILSAFE"
  | "BLOCKED_ALTITUDE_LIMIT"
  | "BLOCKED_DISTANCE_LIMIT"
  | "BLOCKED_TARGET_IN_NFZ"
  | "BLOCKED_TARGET_OUTSIDE_GEOFENCE"
  | "BLOCKED_DOCK_IN_NFZ"
  | "BLOCKED_DOCK_OUTSIDE_GEOFENCE"
  | "BLOCKED_NO_ROUTE"
  | "BLOCKED_INSUFFICIENT_ENERGY";

export interface GateDecision {
  readonly allowed: boolean;
  /** Primary reason (first violation in evaluation order, or approval). */
  readonly code: GateCode;
  /** ALL violated rules, so one bad command shows every reason. */
  readonly violations: readonly GateCode[];
  readonly reason: string;
  readonly sanitized?: OpsCommand;
  readonly source: CommandSource;
  readonly tSim: number;
}

export type GtlOutsideFencePolicy = "reject" | "accept_then_hover";

export type { ActiveFailsafe };
