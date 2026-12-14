/**
 * Agent tool definitions + validation/conversion (protocol §5.3).
 *
 * Schema ranges are deliberately loose — the safety gate holds the real
 * site limits, so a model can neither be trusted with nor blamed for them.
 * Every validated tool call converts to an `OpsCommand` (or a clearly
 * marked simulation-control/telemetry action) and goes through the gate or
 * the runtime's sim-control path. Model output is never executed directly.
 */

import type { OpsCommand } from "../types/commands";
import type { ControllerProfileId } from "../engine/coreAdapter";

export interface ToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly input_schema: {
    readonly type: "object";
    readonly additionalProperties: false;
    readonly required: readonly string[];
    readonly properties: Readonly<Record<string, {
      readonly type: "number" | "string";
      readonly minimum?: number;
      readonly maximum?: number;
      readonly enum?: readonly string[];
    }>>;
  };
}

export const TOOL_DEFINITIONS: readonly ToolDefinition[] = [
  {
    name: "dispatch_go_to_location",
    description: "Fly to a point in site metres (x East, y North, z Up from takeoff). Never use feet. The safety gate validates the target.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["x_m", "y_m", "altitude_m", "speed_ms"],
      properties: {
        x_m: { type: "number" },
        y_m: { type: "number" },
        altitude_m: { type: "number", minimum: 5, maximum: 1500 },
        speed_ms: { type: "number", minimum: 1, maximum: 15 },
      },
    },
  },
  {
    name: "start_patrol_mission",
    description: "Start a named patrol mission defined for this site.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["mission_id"],
      properties: { mission_id: { type: "string" } },
    },
  },
  {
    name: "inject_fault",
    description: "Simulation control only (not a drone command): inject a fault such as gust, rain, or a link outage.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["fault"],
      properties: {
        fault: { type: "string", enum: ["gust", "rain", "rc_link_loss", "lte_link_loss", "gcs_link_loss", "zone_feed_missing"] },
      },
    },
  },
  {
    name: "switch_controller",
    description: "Simulation control only: switch the controller profile. Only works while docked.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["profile"],
      properties: { profile: { type: "string", enum: ["default", "tuned"] } },
    },
  },
  {
    name: "command_override",
    description: "Emergency override: RTH, RTSL (safe landing point), HOVER, or LAND. Overrides execute immediately.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["action"],
      properties: { action: { type: "string", enum: ["RTH", "RTSL", "HOVER", "LAND"] } },
    },
  },
  {
    name: "query_telemetry_report",
    description: "Query the latest telemetry report. Required before answering any question with numbers.",
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: [],
      properties: {},
    },
  },
];

export interface ToolCall {
  readonly name: string;
  readonly input: Readonly<Record<string, unknown>>;
}

export type ToolAction =
  | { readonly kind: "command"; readonly command: OpsCommand }
  | { readonly kind: "inject_fault"; readonly fault: string }
  | { readonly kind: "switch_controller"; readonly profile: ControllerProfileId }
  | { readonly kind: "query_telemetry" };

export type ToolValidation =
  | { readonly ok: true; readonly action: ToolAction }
  | { readonly ok: false; readonly errors: readonly string[] };

function toolByName(name: string): ToolDefinition | undefined {
  return TOOL_DEFINITIONS.find((t) => t.name === name);
}

export function validateToolCall(call: ToolCall): ToolValidation {
  const errors: string[] = [];
  const def = toolByName(call.name);
  if (def === undefined) return { ok: false, errors: [`unknown tool ${call.name}`] };
  const input = call.input;
  if (typeof input !== "object" || input === null) {
    return { ok: false, errors: ["input must be an object"] };
  }
  for (const key of Object.keys(input)) {
    if (!(key in def.input_schema.properties)) errors.push(`unknown field ${key}`);
  }
  for (const req of def.input_schema.required) {
    if (!(req in input)) errors.push(`missing required field ${req}`);
  }
  for (const [key, spec] of Object.entries(def.input_schema.properties)) {
    const v = input[key];
    if (v === undefined) continue;
    if (spec.type === "number") {
      if (typeof v !== "number" || !Number.isFinite(v)) errors.push(`${key} must be a finite number`);
      else {
        if (spec.minimum !== undefined && v < spec.minimum) errors.push(`${key} below minimum ${spec.minimum}`);
        if (spec.maximum !== undefined && v > spec.maximum) errors.push(`${key} above maximum ${spec.maximum}`);
      }
    } else {
      if (typeof v !== "string" || v.length === 0) errors.push(`${key} must be a non-empty string`);
      else if (spec.enum !== undefined && !spec.enum.includes(v)) errors.push(`${key} must be one of ${spec.enum.join("|")}`);
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, action: toToolAction(call) };
}

/** LLM responses are capped at 3 tool calls (protocol §5.6). */
export function validateToolCallBatch(
  calls: readonly ToolCall[],
): { readonly ok: boolean; readonly results: readonly ToolValidation[]; readonly errors: readonly string[] } {
  if (calls.length > 3) {
    return { ok: false, results: [], errors: [`at most 3 tool calls per response, got ${calls.length}`] };
  }
  const results = calls.map(validateToolCall);
  const ok = results.every((r) => r.ok);
  return { ok, results, errors: [] };
}

function num(input: Readonly<Record<string, unknown>>, key: string): number {
  return input[key] as number;
}

function str(input: Readonly<Record<string, unknown>>, key: string): string {
  return input[key] as string;
}

export function toToolAction(call: ToolCall): ToolAction {
  switch (call.name) {
    case "dispatch_go_to_location":
      return {
        kind: "command",
        command: {
          kind: "goto",
          target: { x: num(call.input, "x_m"), y: num(call.input, "y_m"), z: num(call.input, "altitude_m") },
          speedMs: num(call.input, "speed_ms"),
        },
      };
    case "start_patrol_mission":
      return { kind: "command", command: { kind: "patrol", missionId: str(call.input, "mission_id") } };
    case "command_override":
      return {
        kind: "command",
        command: { kind: "override", action: str(call.input, "action") as "RTH" | "RTSL" | "HOVER" | "LAND" },
      };
    case "inject_fault":
      return { kind: "inject_fault", fault: str(call.input, "fault") };
    case "switch_controller":
      return { kind: "switch_controller", profile: str(call.input, "profile") as ControllerProfileId };
    case "query_telemetry_report":
      return { kind: "query_telemetry" };
    default:
      throw new RangeError(`unknown tool ${call.name}`);
  }
}
