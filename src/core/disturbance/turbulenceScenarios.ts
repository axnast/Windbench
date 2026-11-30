/**
 * Named Dryden-turbulence scenarios for v1.2, kept in a separate namespace
 * from the v1.0 `ScenarioId` list. The M6 cost keys and benchmark scenario
 * lists are frozen, so adding v1.2 scenarios must not touch them.
 *
 * A turbulence scenario uses a deterministic mean wind plus Dryden turbulence,
 * with the legacy OU gust sigma set to zero: the two stochastic wind sources
 * must not be counted twice.
 */

import { batteryParams, REALISTIC_PACK, type BatteryPack } from "./battery";
import { DEFAULT_SENSOR_PARAMS } from "./noise";
import type { RawSensorParams } from "../sensing/types";
import type {
  DisturbanceParams,
  DrydenParams,
  SensorParams,
} from "./types";

export type TurbulenceScenarioId =
  | "turb-light"
  | "turb-moderate"
  | "turb-gusty"
  | "turb-strong";

export interface TurbulenceScenarioSpec {
  readonly id: TurbulenceScenarioId;
  readonly name: string;
  /** Steady mean wind speed in m/s, along +x. */
  readonly meanSpeed: number;
  /** Vertical Dryden sigma in m/s; horizontal sigmas are derived. */
  readonly sigmaW: number;
}

export const TURBULENCE_SCENARIOS: Record<
  TurbulenceScenarioId,
  TurbulenceScenarioSpec
> = {
  "turb-light": { id: "turb-light", name: "Turbulent light", meanSpeed: 2, sigmaW: 0.5 },
  "turb-moderate": { id: "turb-moderate", name: "Turbulent moderate", meanSpeed: 5, sigmaW: 1.5 },
  "turb-gusty": { id: "turb-gusty", name: "Turbulent gusty", meanSpeed: 5, sigmaW: 3.0 },
  "turb-strong": { id: "turb-strong", name: "Turbulent strong", meanSpeed: 8, sigmaW: 2.5 },
};

export const TURBULENCE_SCENARIO_IDS = [
  "turb-light", "turb-moderate", "turb-gusty", "turb-strong",
] as const satisfies readonly TurbulenceScenarioId[];

export interface TurbulenceScenarioOptions {
  readonly pack?: BatteryPack;
  readonly battery?: boolean;
  readonly sensors?: boolean;
  readonly stateOfCharge?: number;
  readonly sensorScale?: number;
  readonly windDirectionDeg?: number;
  /** Raw-sensor stream; mutually exclusive with `sensors: true`. */
  readonly rawSensors?: RawSensorParams;
  /** Set false for the paired off-run (same mean wind, no turbulence). */
  readonly turbulence?: boolean;
}

/** Build frozen v1.2 disturbance params for one scenario and seed. */
export function turbulenceParamsFor(
  scenario: TurbulenceScenarioId,
  seed: number,
  options: TurbulenceScenarioOptions = {},
): DisturbanceParams {
  const spec = TURBULENCE_SCENARIOS[scenario];
  const direction = ((options.windDirectionDeg ?? 0) * Math.PI) / 180;
  const pack = options.pack ?? REALISTIC_PACK;
  const scale = options.sensorScale ?? 1;
  const sensors: SensorParams = {
    ...DEFAULT_SENSOR_PARAMS,
    enabled: options.sensors ?? false,
    positionSigma: DEFAULT_SENSOR_PARAMS.positionSigma * scale,
    velocitySigma: DEFAULT_SENSOR_PARAMS.velocitySigma * scale,
    attitudeSigmaRad: DEFAULT_SENSOR_PARAMS.attitudeSigmaRad * scale,
    gyroWhiteSigma: DEFAULT_SENSOR_PARAMS.gyroWhiteSigma * scale,
    gyroBiasWalkSigma: DEFAULT_SENSOR_PARAMS.gyroBiasWalkSigma * scale,
  };
  const turbulence: DrydenParams = {
    enabled: options.turbulence ?? true,
    sigmaW: spec.sigmaW,
    // Protocol §3.2: U_ref = max(2, meanSpeed + 2).
    referenceAirspeed: Math.max(2, spec.meanSpeed + 2),
    altitude: 5,
    rateHz: 100,
  };
  return {
    seed,
    wind: {
      enabled: true,
      mean: [
        spec.meanSpeed * Math.cos(direction),
        spec.meanSpeed * Math.sin(direction),
        0,
      ],
      gustSigma: [0, 0, 0],
      correlationTime: 2,
      cosineGust: null,
      turbulence,
    },
    sensors,
    battery: batteryParams(
      pack,
      options.stateOfCharge ?? 1,
      options.battery ?? false,
    ),
    payload: null,
    ...(options.rawSensors === undefined
      ? {}
      : { rawSensors: options.rawSensors }),
  };
}

