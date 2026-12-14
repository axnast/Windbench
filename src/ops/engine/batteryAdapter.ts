/**
 * Battery wiring between ops and the core battery model (protocol §4.5).
 *
 * The core model (`src/core/disturbance/battery.ts`) is the single SOC
 * source. This adapter only adapts its parameters and offers energy
 * estimates for the gate's feasibility check (Phase 2). `demoMultiplier`
 * scales the pack capacity seen by the core model — mathematically the
 * same as scaling energy rate — and must always be shown in the HUD.
 */

import { REALISTIC_PACK } from "../../core/disturbance/battery";
import type { BatteryParams } from "../../core/disturbance/types";
import { hoverMotorSpeeds, type MultirotorConfig } from "../../core/multirotor/config";

/** Pack capacity (Wh) at nominal voltage. */
export function packEnergyWh(params: BatteryParams): number {
  return params.capacityAh * params.nominalVoltage;
}

/**
 * Battery params for ops: realistic pack, optionally time-scaled so short
 * demos show SOC movement. `demoMultiplier` divides the effective capacity.
 */
export function opsBatteryParams(demoMultiplier = 1, enabled = true): BatteryParams {
  if (!Number.isFinite(demoMultiplier) || demoMultiplier <= 0) {
    throw new RangeError("demoMultiplier must be positive");
  }
  return {
    ...REALISTIC_PACK,
    capacityAh: REALISTIC_PACK.capacityAh / demoMultiplier,
    initialStateOfCharge: 1,
    enabled,
  };
}

/** Hover mechanical power (W) from core motor constants: Σ kQ·ω³ at hover. */
export function hoverMechanicalPowerW(config: MultirotorConfig): number {
  const speeds = hoverMotorSpeeds(config);
  let power = 0;
  for (let i = 0; i < speeds.length; i++) {
    power += config.motors[i]!.kQ * speeds[i]! ** 3;
  }
  return power;
}

/** Electrical draw estimate (W): mechanical power / efficiency. */
export function electricalPowerW(mechanicalPowerW: number, params: BatteryParams): number {
  return mechanicalPowerW / params.efficiency;
}

export interface EnergyNeedInput {
  readonly outboundLenM: number;
  readonly returnLenM: number;
  readonly cruiseSpeedMs: number;
  /** Mean electrical power over the mission (W). */
  readonly powerW: number;
  readonly demoMultiplier: number;
  readonly params: BatteryParams;
}

/** Energy needed for out-and-back flight (Wh, demo-scaled). */
export function estimateEnergyNeedWh(input: EnergyNeedInput): number {
  if (input.cruiseSpeedMs <= 0) throw new RangeError("cruiseSpeedMs must be positive");
  const seconds = (input.outboundLenM + input.returnLenM) / input.cruiseSpeedMs;
  return ((input.powerW * seconds) / 3600) * input.demoMultiplier;
}

export interface EnergyFeasibility {
  readonly feasible: boolean;
  readonly needWh: number;
  /** Projected SOC after the mission (%). */
  readonly socAfterPct: number;
  /** Minimum acceptable projected SOC (%). */
  readonly requiredSocPct: number;
}

/** Require soc_after >= lowBatteryThreshold + margin (protocol §4.5). */
export function checkEnergyFeasibility(
  input: EnergyNeedInput & { readonly socPct: number; readonly lowBatterySocPct: number },
  marginPct = 5,
): EnergyFeasibility {
  const needWh = estimateEnergyNeedWh(input);
  const packWh = packEnergyWh(input.params);
  const socAfterPct = input.socPct - (100 * needWh) / packWh;
  const requiredSocPct = input.lowBatterySocPct + marginPct;
  return { feasible: socAfterPct >= requiredSocPct, needWh, socAfterPct, requiredSocPct };
}
