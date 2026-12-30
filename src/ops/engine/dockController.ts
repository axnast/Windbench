/**
 * Dock enclosure + precision-landing lock (protocol §4.7). All thresholds
 * DESIGN-CHOICE, collected in one config object so the study can state them.
 *
 * "Lock" here is loiter accuracy against truth state (no vision model):
 * horizontal error < 0.25 m and attitude within the envelope gate, sustained
 * (with decay) for 1.5 s. Search timeout fires PRECISION_LANDING_TIMEOUT
 * handling in the failsafe FSM via `plSearchSec`.
 *
 * Attitude gate (postmortem F1): a fixed 6 deg cap was unreachable at the v1.5
 * calibrated gust — holding station in 9 m/s needs ~14.7 deg of steady tilt —
 * so the gate is derived from the plant envelope at the current *wind
 * estimate*: `envelopeTilt(estimate) + margin`, floored. See envelope.ts.
 */

import {
  lockTiltGateRad,
  type EnvelopeParams,
} from "./envelope";

export interface DockConfig {
  readonly enclosureTravelSec: number;
  readonly arrivalRadiusM: number;
  readonly searchAltitudeM: number;
  readonly lockRadiusM: number;
  readonly lockRequiredSec: number;
  readonly lockDecayRate: number;
  readonly descentRateMs: number;
  readonly searchTimeoutSec: number;
  /** DESIGN-CHOICE margin above the wind-required steady tilt (rad). */
  readonly lockTiltMarginRad: number;
  /** DESIGN-CHOICE gate floor for calm air (rad). */
  readonly lockTiltFloorRad: number;
}

/** DESIGN-CHOICE defaults (protocol §4.7). */
export const DEFAULT_DOCK_CONFIG: DockConfig = {
  enclosureTravelSec: 4,
  // DESIGN-CHOICE (amended pre-freeze 2026-12-14, protocol §4.7): 3 m, not
  // 0.8 m — in storm wind the drone may never station-keep within 0.8 m at
  // task altitude, so search must begin from a wider arrival gate.
  arrivalRadiusM: 3.0,
  searchAltitudeM: 3.0,
  lockRadiusM: 0.25,
  lockRequiredSec: 1.5,
  lockDecayRate: 2,
  descentRateMs: 0.5,
  searchTimeoutSec: 8,
  // DESIGN-CHOICE (maintainer decision 2026-12-30): 2 deg above the tilt the
  // wind demands, and never tighter than the old 6 deg cap in calm air.
  lockTiltMarginRad: (2 * Math.PI) / 180,
  lockTiltFloorRad: (6 * Math.PI) / 180,
};

export type EnclosureState = "CLOSED" | "OPENING" | "OPEN" | "CLOSING";

export interface PrecisionLandingInput {
  readonly horizontalErrorM: number;
  readonly rollRad: number;
  readonly pitchRad: number;
  /** Current altitude AGL (m). When present, lock/search only accumulate
   * near the search altitude — the transit descent from task altitude is
   * not part of the 8 s search budget. */
  readonly altitudeM?: number;
  /**
   * Ops wind *estimate* (m/s), i.e. the FSM 1 s low-pass — never the
   * simulator's true wind. When absent the gate falls back to its floor.
   */
  readonly windEstimateMs?: number;
}

export class DockController {
  private readonly config: DockConfig;
  private readonly envelope: EnvelopeParams | null;
  private enclosure: EnclosureState = "CLOSED";
  private enclosureTimerSec = 0;
  private lockSec = 0;
  private searchSec = 0;
  private searching = false;
  private lockAchieved = false;
  private lastGateRad: number;

  constructor(config: DockConfig = DEFAULT_DOCK_CONFIG, envelope?: EnvelopeParams) {
    this.config = config;
    // Without plant parameters the gate cannot be wind-derived, so it stays at
    // its floor (the old fixed cap). The runtime always supplies the envelope.
    this.envelope = envelope ?? null;
    this.lastGateRad = config.lockTiltFloorRad;
  }

  get configValues(): DockConfig {
    return this.config;
  }

  /** Attitude gate in force at the last update (rad). */
  get lockTiltGateRad(): number {
    return this.lastGateRad;
  }

  get enclosureState(): EnclosureState {
    return this.enclosure;
  }

  get isOpen(): boolean {
    return this.enclosure === "OPEN";
  }

  get lockSeconds(): number {
    return this.lockSec;
  }

  get searchSeconds(): number {
    return this.searchSec;
  }

  get inPrecisionSearch(): boolean {
    return this.searching;
  }

  get precisionLocked(): boolean {
    return this.lockAchieved;
  }

  /** Back to a fresh dock: enclosure closed, no search in progress. */
  reset(): void {
    this.enclosure = "CLOSED";
    this.enclosureTimerSec = 0;
    this.lockSec = 0;
    this.searchSec = 0;
    this.searching = false;
    this.lockAchieved = false;
    this.lastGateRad = this.config.lockTiltFloorRad;
  }

  requestOpen(): void {
    if (this.enclosure === "CLOSED" || this.enclosure === "CLOSING") {
      this.enclosure = "OPENING";
      this.enclosureTimerSec = 0;
    }
  }

  requestClose(): void {
    if (this.enclosure === "OPEN" || this.enclosure === "OPENING") {
      this.enclosure = "CLOSING";
      this.enclosureTimerSec = 0;
    }
  }

  /** True when the drone is within the dock arrival radius (RTH → search). */
  arrivedAtDock(horizontalErrorM: number): boolean {
    return horizontalErrorM <= this.config.arrivalRadiusM;
  }

  enterPrecisionSearch(): void {
    this.searching = true;
    this.lockSec = 0;
    this.searchSec = 0;
    this.lockAchieved = false;
  }

  exitPrecisionSearch(): void {
    this.searching = false;
  }

  /**
   * Advance enclosure travel and, while searching, the lock accumulator.
   * Returns the precision-landing signals for this tick.
   */
  update(dt: number, input?: PrecisionLandingInput): { readonly timeout: boolean } {
    if (this.enclosure === "OPENING" || this.enclosure === "CLOSING") {
      this.enclosureTimerSec += dt;
      if (this.enclosureTimerSec >= this.config.enclosureTravelSec) {
        this.enclosure = this.enclosure === "OPENING" ? "OPEN" : "CLOSED";
        this.enclosureTimerSec = 0;
      }
    }

    let timeout = false;
    if (this.searching && input !== undefined && !this.lockAchieved) {
      const altOk =
        input.altitudeM === undefined ||
        input.altitudeM <= this.config.searchAltitudeM + 2;
      if (altOk) this.searchSec += dt;
      this.lastGateRad =
        this.envelope === null
          ? this.config.lockTiltFloorRad
          : lockTiltGateRad(
              this.envelope,
              input.windEstimateMs ?? 0,
              this.config.lockTiltMarginRad,
              this.config.lockTiltFloorRad,
            );
      const tiltOk =
        Math.max(Math.abs(input.rollRad), Math.abs(input.pitchRad)) < this.lastGateRad;
      if (altOk && input.horizontalErrorM < this.config.lockRadiusM && tiltOk) {
        this.lockSec += dt;
      } else {
        this.lockSec = Math.max(0, this.lockSec - this.config.lockDecayRate * dt);
      }
      if (this.lockSec >= this.config.lockRequiredSec) {
        this.lockAchieved = true;
      } else if (this.searchSec > this.config.searchTimeoutSec) {
        timeout = true;
      }
    }
    return { timeout };
  }
}
