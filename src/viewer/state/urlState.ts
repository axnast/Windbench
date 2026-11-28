/**
 * Versioned, pure shareable-viewer state.
 *
 * Encoding: `#s=<base64url(utf8(json))>`. No telemetry, trail, time or
 * estimator state is included: a shared link starts a fresh flight.
 */

import type { ControllerParams } from "../../core/control/types";
import type { ScenarioId } from "../../core/disturbance/scenario";
import type { Vec3 } from "../../core/math/vec3";
import { SCENARIO_IDS } from "../../core/disturbance/scenario";
import {
  DEFAULT_VIEWER_DISTURBANCE,
  type ViewerDisturbanceSettings,
  type ViewerEstimatorKind,
  type ViewerPackId,
  type ViewerPayloadSize,
  type ViewerSensingMode,
} from "../sim/disturbanceConfig";
import type { PayloadSpec } from "../../core/disturbance/types";
import { MISSIONS, type MissionId } from "../sim/mission";
import { PRESETS, type PresetId } from "../ui/presets";
import { SPEED_MAX, SPEED_MIN } from "../sim/constants";

export const URL_STATE_VERSION = 1 as const;

export interface ViewerUrlStateV1 {
  readonly v: 1;
  readonly mission: MissionId | null;
  readonly speed: number;
  readonly setpoint: { readonly position: Vec3; readonly yaw: number };
  readonly preset: PresetId | "custom";
  readonly gains: ControllerParams;
  readonly disturbance: ViewerDisturbanceSettings;
  readonly view: {
    readonly follow: boolean;
    readonly axes: boolean;
    readonly trailCapacity: number;
  };
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array {
  const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function allFinite(value: unknown): boolean {
  if (isFiniteNumber(value)) return true;
  if (Array.isArray(value)) return value.every(allFinite);
  if (value !== null && typeof value === "object") {
    return Object.values(value).every(allFinite);
  }
  return false;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function wrap(value: number): number {
  const twoPi = 2 * Math.PI;
  let result = value % twoPi;
  if (result > Math.PI) result -= twoPi;
  if (result < -Math.PI) result += twoPi;
  return result;
}

/** Validate and clamp a decoded state. Unknown fields are ignored. */
export function clampViewerUrlState(input: ViewerUrlStateV1): ViewerUrlStateV1 | null {
  if (input.v !== URL_STATE_VERSION) return null;
  if (!allFinite(input.gains) || !isFiniteNumber(input.speed) || !isFiniteNumber(input.setpoint.yaw)) return null;
  if (!input.setpoint.position.every(isFiniteNumber)) return null;
  const mission: MissionId | null =
    input.mission === null || input.mission in MISSIONS ? input.mission : null;
  const preset: PresetId | "custom" =
    input.preset === "custom" || PRESETS.some((candidate) => candidate.id === input.preset)
      ? input.preset
      : "custom";

  const scenario: ScenarioId = SCENARIO_IDS.includes(input.disturbance.scenario as ScenarioId)
    ? input.disturbance.scenario
    : DEFAULT_VIEWER_DISTURBANCE.scenario;
  const mode: ViewerSensingMode =
    input.disturbance.sensing.mode === "legacy" ||
    input.disturbance.sensing.mode === "raw" ||
    input.disturbance.sensing.mode === "off"
      ? input.disturbance.sensing.mode
      : "off";
  const estimator: ViewerEstimatorKind =
    input.disturbance.sensing.estimator === "eskf" ? "eskf" : "complementary";
  const sensing = { mode, estimator };
  const disturbance: Omit<ViewerDisturbanceSettings, "pack" | "payloadSize" | "payload"> & {
    pack: ViewerPackId;
    payloadSize: ViewerPayloadSize;
    payload: PayloadSpec | null;
  } = {
    scenario,
    seed: clamp(Math.floor(input.disturbance.seed), 0, 0xffffffff),
    sensing,
    battery: input.disturbance.battery === true,
    pack: input.disturbance.pack === "stress" ? "stress" : "realistic",
    stateOfCharge: clamp(input.disturbance.stateOfCharge, 0, 1),
    payloadSize: input.disturbance.payloadSize === "stress" ? "stress" : "small",
    payload: null,
  };
  if (
    input.disturbance.payload !== null &&
    isFiniteNumber(input.disturbance.payload.mass) &&
    input.disturbance.payload.position.every(isFiniteNumber) &&
    input.disturbance.payload.mass >= 0 &&
    input.disturbance.payload.mass <= 1 &&
    input.disturbance.payload.position.every((value) => Math.abs(value) <= 1)
  ) {
    disturbance.payload = {
      mass: input.disturbance.payload.mass,
      position: [...input.disturbance.payload.position],
    };
  }

  const capacity = [200, 600, 1200, 3000].includes(input.view.trailCapacity)
    ? input.view.trailCapacity
    : 600;
  return {
    v: URL_STATE_VERSION,
    mission,
    speed: clamp(input.speed, SPEED_MIN, SPEED_MAX),
    setpoint: {
      position: [
        clamp(input.setpoint.position[0], -100, 100),
        clamp(input.setpoint.position[1], -100, 100),
        clamp(input.setpoint.position[2], 0, 50),
      ],
      yaw: wrap(input.setpoint.yaw),
    },
    preset,
    gains: input.gains,
    disturbance,
    view: {
      follow: input.view.follow === true,
      axes: input.view.axes === true,
      trailCapacity: capacity,
    },
  };
}

export function serializeViewerUrlState(state: ViewerUrlStateV1): string | null {
  const encoded = toBase64Url(new TextEncoder().encode(JSON.stringify(state)));
  if (encoded.length > 4096) return null;
  return encoded;
}

export function parseViewerUrlState(hash: string): ViewerUrlStateV1 | null {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!raw.startsWith("s=")) return null;
  try {
    const json = new TextDecoder().decode(fromBase64Url(raw.slice(2)));
    const parsed: unknown = JSON.parse(json);
    if (parsed === null || typeof parsed !== "object") return null;
    return clampViewerUrlState(parsed as ViewerUrlStateV1);
  } catch {
    return null;
  }
}
