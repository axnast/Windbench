/**
 * Ops command types (protocol §5.1). The safety gate that consumes these is
 * Phase 2; Phase 1's runtime accepts these as already-approved commands.
 */

import type { Vec3 } from "./airspace";

export type CommandSource = "ui" | "voice" | "llm" | "alarm" | "preset" | "failsafe";

export type FailsafeOverrideAction = "RTH" | "RTSL" | "HOVER" | "LAND";

export type OpsCommand =
  | { readonly kind: "goto"; readonly target: Vec3; readonly speedMs: number }
  | { readonly kind: "patrol"; readonly missionId: string }
  | { readonly kind: "override"; readonly action: FailsafeOverrideAction };
