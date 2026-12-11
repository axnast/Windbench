/**
 * Versioned, pure shareable-viewer state.
 *
 * Encoding: `#s=<base64url(utf8(json))>`. No telemetry, trail, time or
 * estimator state is included: a shared link starts a fresh flight.
 *
 * The payload is untrusted input. `clampViewerUrlState` checks every field
 * structurally before using it and returns null (defaults are kept) when the
 * essential parts - gains, setpoint or speed - are malformed. Optional parts
 * (mission, preset, disturbance, view) fall back to safe defaults.
 */

import { validateControllerParams } from "../../core/control/controller";
import type { ControllerParams, PidGains } from "../../core/control/types";
import type { ScenarioId } from "../../core/disturbance/scenario";
import type { Vec3 } from "../../core/math/vec3";
import { SCENARIO_IDS } from "../../core/disturbance/scenario";
import {
  DEFAULT_VIEWER_DISTURBANCE,
  type ViewerDisturbanceSettings,
  type ViewerEstimatorKind,
  type ViewerSensingMode,
} from "../sim/disturbanceConfig";
import type { PayloadSpec } from "../../core/disturbance/types";
import { MISSIONS, type MissionId } from "../sim/mission";
import { PRESETS, type PresetId } from "../ui/presets";
import {
  SETPOINT_MAX_ALTITUDE,
  SETPOINT_MIN_ALTITUDE,
  SETPOINT_XY_LIMIT,
  SPEED_MAX,
  SPEED_MIN,
} from "../sim/constants";

export const URL_STATE_VERSION = 1 as const;
/** The serializer refuses longer payloads, so a longer hash cannot be valid. */
export const MAX_URL_STATE_LENGTH = 4096;
/** Sanity bound on numeric gains: a crafted link must not overflow the loop. */
const MAX_ABS_GAIN = 1e6;
const TRAIL_CAPACITIES: readonly number[] = [200, 600, 1200, 3000];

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

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** A finite gain-like number inside the sanity bound. */
function isGain(value: unknown): value is number {
  return isFiniteNumber(value) && Math.abs(value) <= MAX_ABS_GAIN;
}

function gainVec3(value: unknown): Vec3 | null {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(isGain)) return null;
  return [value[0] as number, value[1] as number, value[2] as number];
}

function pidGainsOf(value: unknown): PidGains | null {
  if (!isObject(value)) return null;
  const { kp, ki, kd } = value;
  if (!isGain(kp) || !isGain(ki) || !isGain(kd)) return null;
  return { kp, ki, kd };
}

/** Structural check plus the controller's own invariants. */
function controllerParamsOf(value: unknown): ControllerParams | null {
  if (!isObject(value)) return null;
  const { mass, inertiaDiagonal, gravity, position, attitude, rate } = value;
  const inertia = gainVec3(inertiaDiagonal);
  const gravityVector = gainVec3(gravity);
  if (
    !isGain(mass) ||
    inertia === null ||
    gravityVector === null ||
    !isObject(position) ||
    !isObject(attitude) ||
    !isObject(rate)
  ) {
    return null;
  }
  const positionGains = pidGainsOf(position.gains);
  const rateGains = pidGainsOf(rate.gains);
  const maxAngularAcceleration = gainVec3(rate.maxAngularAcceleration);
  const {
    integralSeparation,
    integralDwell,
    integralTrimGain,
    integralReleaseGuard,
    maxAccelXY,
    maxAccelZ,
    maxTilt,
    minThrust,
    maxThrust,
  } = position;
  const { tiltGain, yawGain, maxTiltRate, maxYawRate, maxBodyRate } = attitude;
  const { derivativeCutoff } = rate;
  if (
    positionGains === null ||
    rateGains === null ||
    maxAngularAcceleration === null ||
    !isGain(integralSeparation) ||
    !isGain(integralDwell) ||
    !isGain(integralTrimGain) ||
    !isGain(integralReleaseGuard) ||
    !isGain(maxAccelXY) ||
    !isGain(maxAccelZ) ||
    !isGain(maxTilt) ||
    !isGain(minThrust) ||
    !isGain(maxThrust) ||
    !isGain(tiltGain) ||
    !isGain(yawGain) ||
    !isGain(maxTiltRate) ||
    !isGain(maxYawRate) ||
    !isGain(maxBodyRate) ||
    !isGain(derivativeCutoff)
  ) {
    return null;
  }
  const candidate: ControllerParams = {
    mass,
    inertiaDiagonal: inertia,
    gravity: gravityVector,
    position: {
      gains: positionGains,
      integralSeparation,
      integralDwell,
      integralTrimGain,
      integralReleaseGuard,
      maxAccelXY,
      maxAccelZ,
      maxTilt,
      minThrust,
      maxThrust,
    },
    attitude: { tiltGain, yawGain, maxTiltRate, maxYawRate, maxBodyRate },
    rate: { gains: rateGains, derivativeCutoff, maxAngularAcceleration },
  };
  try {
    validateControllerParams(candidate);
  } catch {
    return null;
  }
  return candidate;
}

/** Only positive, small payloads are accepted; the installer rejects the rest. */
function payloadOf(value: unknown): PayloadSpec | null {
  if (!isObject(value)) return null;
  const { mass, position } = value;
  const offset = gainVec3(position);
  if (!isGain(mass) || offset === null) return null;
  if (mass <= 0 || mass > 1) return null;
  if (offset.some((component) => Math.abs(component) > 1)) return null;
  return { mass, position: offset };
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
export function clampViewerUrlState(input: unknown): ViewerUrlStateV1 | null {
  if (!isObject(input) || input.v !== URL_STATE_VERSION) return null;
  if (!isFiniteNumber(input.speed)) return null;
  if (!isObject(input.setpoint)) return null;
  const setpointInput = input.setpoint;
  if (!isFiniteNumber(setpointInput.yaw)) return null;
  const rawPosition = setpointInput.position;
  if (
    !Array.isArray(rawPosition) ||
    rawPosition.length !== 3 ||
    !rawPosition.every(isFiniteNumber)
  ) {
    return null;
  }
  const gains = controllerParamsOf(input.gains);
  if (gains === null) return null;

  // `in` would walk the prototype chain (e.g. "__proto__"), so require an own
  // key of the mission table.
  const mission: MissionId | null =
    typeof input.mission === "string" && Object.hasOwn(MISSIONS, input.mission)
      ? (input.mission as MissionId)
      : null;
  const preset: PresetId | "custom" =
    typeof input.preset === "string" &&
    (input.preset === "custom" || PRESETS.some((candidate) => candidate.id === input.preset))
      ? (input.preset as PresetId | "custom")
      : "custom";

  const disturbanceInput = isObject(input.disturbance) ? input.disturbance : {};
  const sensingInput = isObject(disturbanceInput.sensing) ? disturbanceInput.sensing : {};
  const scenario: ScenarioId =
    typeof disturbanceInput.scenario === "string" &&
    SCENARIO_IDS.includes(disturbanceInput.scenario as ScenarioId)
      ? (disturbanceInput.scenario as ScenarioId)
      : DEFAULT_VIEWER_DISTURBANCE.scenario;
  const mode: ViewerSensingMode =
    sensingInput.mode === "legacy" || sensingInput.mode === "raw" || sensingInput.mode === "off"
      ? sensingInput.mode
      : "off";
  const estimator: ViewerEstimatorKind =
    sensingInput.estimator === "eskf" ? "eskf" : "complementary";
  const seed = isFiniteNumber(disturbanceInput.seed)
    ? clamp(Math.floor(disturbanceInput.seed), 0, 0xffffffff)
    : DEFAULT_VIEWER_DISTURBANCE.seed;
  const stateOfCharge = isFiniteNumber(disturbanceInput.stateOfCharge)
    ? clamp(disturbanceInput.stateOfCharge, 0, 1)
    : DEFAULT_VIEWER_DISTURBANCE.stateOfCharge;
  const disturbance: ViewerDisturbanceSettings = {
    scenario,
    seed,
    sensing: { mode, estimator },
    battery: disturbanceInput.battery === true,
    pack: disturbanceInput.pack === "stress" ? "stress" : "realistic",
    stateOfCharge,
    payloadSize: disturbanceInput.payloadSize === "stress" ? "stress" : "small",
    payload: payloadOf(disturbanceInput.payload),
  };

  const viewInput = isObject(input.view) ? input.view : {};
  const capacity = TRAIL_CAPACITIES.includes(viewInput.trailCapacity as number)
    ? (viewInput.trailCapacity as number)
    : 600;
  return {
    v: URL_STATE_VERSION,
    mission,
    speed: clamp(input.speed, SPEED_MIN, SPEED_MAX),
    setpoint: {
      position: [
        clamp(rawPosition[0] as number, -SETPOINT_XY_LIMIT, SETPOINT_XY_LIMIT),
        clamp(rawPosition[1] as number, -SETPOINT_XY_LIMIT, SETPOINT_XY_LIMIT),
        clamp(rawPosition[2] as number, SETPOINT_MIN_ALTITUDE, SETPOINT_MAX_ALTITUDE),
      ],
      yaw: wrap(setpointInput.yaw),
    },
    preset,
    gains,
    disturbance,
    view: {
      follow: viewInput.follow === true,
      axes: viewInput.axes === true,
      trailCapacity: capacity,
    },
  };
}

export function serializeViewerUrlState(state: ViewerUrlStateV1): string | null {
  const encoded = toBase64Url(new TextEncoder().encode(JSON.stringify(state)));
  if (encoded.length > MAX_URL_STATE_LENGTH) return null;
  return encoded;
}

export function parseViewerUrlState(hash: string): ViewerUrlStateV1 | null {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!raw.startsWith("s=") || raw.length - 2 > MAX_URL_STATE_LENGTH) return null;
  try {
    const json = new TextDecoder().decode(fromBase64Url(raw.slice(2)));
    const parsed: unknown = JSON.parse(json);
    return clampViewerUrlState(parsed);
  } catch {
    return null;
  }
}
