/**
 * Pure viewer-side disturbance settings → core `DisturbanceParams`.
 *
 * Keeping this conversion DOM-free makes the viewer's "everything off" default
 * directly testable against the frozen bit-identical M3 trace.
 */

import {
  COMPLEMENTARY_DEFAULTS,
  ESKF_DEFAULTS,
  DEFAULT_RAW_SENSOR_PARAMS,
  type EstimatorParams,
} from "../../core/sensing";
import type { MultirotorConfig } from "../../core/multirotor/config";
import type { ControllerParams } from "../../core/control/types";
import {
  REALISTIC_PACK,
  STRESS_PACK,
  type BatteryPack,
} from "../../core/disturbance/battery";
import {
  PAYLOAD_LARGE_STRESS,
  PAYLOAD_SMALL,
} from "../../core/disturbance/payload";
import {
  disturbanceParamsFor,
  type ScenarioId,
} from "../../core/disturbance/scenario";
import type {
  DisturbanceParams,
  PayloadSpec,
} from "../../core/disturbance/types";

export type ViewerPackId = "realistic" | "stress";
export type ViewerPayloadSize = "small" | "stress";
export type ViewerSensingMode = "off" | "legacy" | "raw";
export type ViewerEstimatorKind = "complementary" | "eskf";

export interface ViewerSensingSettings {
  readonly mode: ViewerSensingMode;
  readonly estimator: ViewerEstimatorKind;
}

export interface ViewerDisturbanceSettings {
  readonly scenario: ScenarioId;
  readonly seed: number;
  readonly sensing: ViewerSensingSettings;
  readonly battery: boolean;
  readonly pack: ViewerPackId;
  /** 0–1, passed to the battery model. */
  readonly stateOfCharge: number;
  /** Which payload the Drop button installs; Small is the safe default. */
  readonly payloadSize: ViewerPayloadSize;
  readonly payload: PayloadSpec | null;
}

/** Every model inactive: the runner stays on the pre-M5 code path. */
export const DEFAULT_VIEWER_SENSING: ViewerSensingSettings = {
  mode: "off",
  estimator: "complementary",
};

export const DEFAULT_VIEWER_DISTURBANCE: ViewerDisturbanceSettings = {
  scenario: "calm",
  seed: 1,
  sensing: DEFAULT_VIEWER_SENSING,
  battery: false,
  pack: "realistic",
  stateOfCharge: 1,
  payloadSize: "small",
  payload: null,
};

export function viewerPack(id: ViewerPackId): BatteryPack {
  return id === "stress" ? STRESS_PACK : REALISTIC_PACK;
}

export function viewerPayload(size: ViewerPayloadSize): PayloadSpec {
  return size === "stress" ? PAYLOAD_LARGE_STRESS : PAYLOAD_SMALL;
}

export function buildDisturbanceParams(
  settings: ViewerDisturbanceSettings,
): DisturbanceParams {
  const { seed } = settings;
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError("viewer disturbance seed must be a 32-bit unsigned integer");
  }
  return disturbanceParamsFor(settings.scenario, seed, {
    sensors: settings.sensing.mode === "legacy",
    ...(settings.sensing.mode === "raw"
      ? { rawSensors: { ...DEFAULT_RAW_SENSOR_PARAMS, enabled: true } }
      : {}),
    battery: settings.battery,
    pack: viewerPack(settings.pack),
    stateOfCharge: settings.stateOfCharge,
    payload:
      settings.payload === null
        ? null
        : { atTime: 0, payload: settings.payload },
  });
}

/** Estimator params for the viewer's selected sensing mode. */
export function estimatorParamsFor(
  settings: ViewerDisturbanceSettings,
): EstimatorParams | null {
  if (settings.sensing.mode !== "raw") return null;
  return settings.sensing.estimator === "eskf" ? ESKF_DEFAULTS : COMPLEMENTARY_DEFAULTS;
}

/** Build the core plant, including the opt-in estimator. */
export function buildViewerPlant(
  config: MultirotorConfig,
  params: ControllerParams,
  settings: ViewerDisturbanceSettings,
): { readonly config: MultirotorConfig; readonly params: ControllerParams; readonly estimator: EstimatorParams | null } {
  return { config, params, estimator: estimatorParamsFor(settings) };
}
