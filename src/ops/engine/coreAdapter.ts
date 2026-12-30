/**
 * The one bridge between ops logic and the pure core simulator
 * (`simulateStep`). Ops runtime state lives here; core state stays explicit
 * plain data passed step to step. `src/core/` is not edited (protocol §0.1).
 *
 * Guidance (cruise speed, vertical descent, hover hold) is implemented in
 * ops as a moving setpoint with velocity feedforward — the core setpoint
 * API has no such modes. Coordinates: core world frame at yaw 0 is ENU
 * (x East, y North, z Up), matching the ops convention.
 */

import {
  defaultControllerParams,
  initialControllerState,
} from "../../core/control/controller";
import type { ControllerParams, Setpoint } from "../../core/control/types";
import { QUAT_IDENTITY, quatToEulerZYX } from "../../core/math/quat";
import type { Vec3 as CoreVec3 } from "../../core/math/vec3";
import { makeHex, type MultirotorConfig } from "../../core/multirotor/config";
import type { MultirotorState } from "../../core/multirotor/dynamics";
import {
  simulateStep,
  type CoreState,
  type SimulationPlant,
} from "../../core/simulation/loop";
import { createDisturbanceState } from "../../core/disturbance/step";
import type { DisturbanceParams } from "../../core/disturbance/types";
import { withGains } from "../../core/tuning/params";
import tunedJson from "../../../data/tunedGains.json";
import type { Vec3 } from "../types/airspace";
import { electricalPowerW, hoverMechanicalPowerW, opsBatteryParams } from "./batteryAdapter";
import { envelopeParamsFromConfig, type EnvelopeParams } from "./envelope";

export const OPS_DT = 0.001;

export type ControllerProfileId = "default" | "tuned";

export interface WindbenchStepSnapshot {
  readonly simTimeSec: number;
  readonly positionEnu: Vec3;
  readonly velocityEnu: Vec3;
  /** [roll, pitch, yaw] rad, Z-Y-X. */
  readonly eulerRad: Vec3;
  /** Core quaternion [w, x, y, z] (visualisation attitude). */
  readonly orientationQuat: readonly [number, number, number, number];
  readonly motorThrustsN: readonly number[];
  /** % of rotors commanded at their speed ceiling on the last step. */
  readonly motorSaturationPct: number;
  readonly windVectorEnu: Vec3;
  readonly positionErrorM: number;
  readonly socPct: number;
  /** Mechanical rotor power from core battery diagnostics (W). */
  readonly powerW: number;
  /** True when the core ground plane reported contact on the last step. */
  readonly contacted: boolean;
}

export interface WindbenchCoreAdapter {
  readonly dt: number;
  readonly massKg: number;
  readonly rotorCount: number;
  /** Vehicle attitude envelope read from the committed plant. */
  readonly envelope: EnvelopeParams;
  reset(seed: number): void;
  setPositionSetpoint(target: Vec3, cruiseSpeedMs: number): void;
  setHoverHold(): void;
  setVerticalDescent(rateMs: number): void;
  setControllerProfile(p: ControllerProfileId): void;
  injectWindOverride(g: { speedMs: number; directionDeg: number; turbulence: number }): void;
  step(): WindbenchStepSnapshot;
  currentSnapshot(): WindbenchStepSnapshot;
}

export interface CoreAdapterOptions {
  readonly demoMultiplier?: number;
  readonly batteryEnabled?: boolean;
  /** Ground plane contact is required for landing detection. */
  readonly config?: MultirotorConfig;
}

type GuidanceMode =
  | { readonly kind: "hover" }
  | { readonly kind: "goto"; readonly target: Vec3; readonly cruiseSpeedMs: number }
  | { readonly kind: "descent"; readonly rateMs: number };

function toCore(v: Vec3): CoreVec3 {
  return [v.x, v.y, v.z];
}

function toOps(v: CoreVec3): Vec3 {
  return { x: v[0], y: v[1], z: v[2] };
}

const tunedVector = (tunedJson as { readonly vector: readonly number[] }).vector;

export function profileParams(
  config: MultirotorConfig,
  profile: ControllerProfileId,
): ControllerParams {
  const base = defaultControllerParams(config);
  return profile === "tuned" ? withGains(base, tunedVector) : base;
}

/** Disturbance params owned by the adapter; `wind.mean` is ramped by ops. */
export function opsDisturbanceParams(
  seed: number,
  demoMultiplier: number,
  batteryEnabled: boolean,
): DisturbanceParams {
  return {
    seed,
    wind: {
      enabled: true,
      mean: [0, 0, 0],
      gustSigma: [0, 0, 0],
      correlationTime: 2,
      cosineGust: null,
    },
    sensors: {
      enabled: false,
      positionSigma: 0,
      velocitySigma: 0,
      attitudeSigmaRad: 0,
      gyroWhiteSigma: 0,
      gyroBiasWalkSigma: 0,
    },
    battery: opsBatteryParams(demoMultiplier, batteryEnabled),
    payload: null,
  };
}

export class CoreAdapter implements WindbenchCoreAdapter {
  readonly dt = OPS_DT;
  readonly massKg: number;
  readonly rotorCount: number;
  readonly envelope: EnvelopeParams;

  private readonly config: MultirotorConfig;
  private readonly demoMultiplier: number;
  private readonly batteryEnabled: boolean;
  private paramsDefault: ControllerParams;
  private paramsTuned: ControllerParams;
  private plant: SimulationPlant;
  private core: CoreState;
  private disturbanceParams: DisturbanceParams | null = null;
  private seed = 0;
  private stepCount = 0;
  private mode: GuidanceMode = { kind: "hover" };
  private guidance: Vec3 = { x: 0, y: 0, z: 0 };
  private guidanceVelocity: Vec3 = { x: 0, y: 0, z: 0 };
  private lastThrustsN: readonly number[] = [];
  private lastSaturationPct = 0;
  private lastWind: Vec3 = { x: 0, y: 0, z: 0 };
  private lastSocPct = 100;
  private lastPowerW = 0;
  private lastContacted = false;
  private profile: ControllerProfileId = "default";

  constructor(options: CoreAdapterOptions = {}) {
    this.config = options.config ?? makeHex({ groundPlane: true });
    this.demoMultiplier = options.demoMultiplier ?? 1;
    this.batteryEnabled = options.batteryEnabled ?? true;
    this.massKg = this.config.mass;
    this.rotorCount = this.config.motors.length;
    this.envelope = envelopeParamsFromConfig(this.config);
    this.paramsDefault = defaultControllerParams(this.config);
    this.paramsTuned = withGains(this.paramsDefault, tunedVector);
    this.plant = { config: this.config, params: this.paramsDefault };
    this.core = this.freshCoreState(0);
  }

  private freshCoreState(seed: number): CoreState {
    this.disturbanceParams = opsDisturbanceParams(seed, this.demoMultiplier, this.batteryEnabled);
    this.seed = seed;
    const multirotor: MultirotorState = {
      body: {
        position: [0, 0, 0],
        velocity: [0, 0, 0],
        orientation: QUAT_IDENTITY,
        angularVelocity: [0, 0, 0],
      },
      motorSpeeds: this.config.motors.map(() => 0),
    };
    return {
      multirotor,
      controller: initialControllerState(),
      disturbance: createDisturbanceState(this.disturbanceParams),
      disturbanceParams: this.disturbanceParams,
      diagnostics: null,
      trueConfig: this.config,
    };
  }

  reset(seed: number): void {
    this.core = this.freshCoreState(seed);
    this.stepCount = 0;
    this.mode = { kind: "hover" };
    this.guidance = { x: 0, y: 0, z: 0 };
    this.guidanceVelocity = { x: 0, y: 0, z: 0 };
    this.lastThrustsN = [];
    this.lastSaturationPct = 0;
    this.lastWind = { x: 0, y: 0, z: 0 };
    this.lastSocPct = 100;
    this.lastPowerW = 0;
    this.lastContacted = false;
  }

  get seedValue(): number {
    return this.seed;
  }

  get controllerProfile(): ControllerProfileId {
    return this.profile;
  }

  /** Current guidance target (where the setpoint is heading). */
  get guidanceTarget(): Vec3 {
    return this.mode.kind === "goto" ? this.mode.target : this.guidance;
  }

  setPositionSetpoint(target: Vec3, cruiseSpeedMs: number): void {
    if (!Number.isFinite(cruiseSpeedMs) || cruiseSpeedMs <= 0) {
      throw new RangeError("cruiseSpeedMs must be positive");
    }
    this.mode = { kind: "goto", target, cruiseSpeedMs };
  }

  setHoverHold(): void {
    const pos = toOps(this.core.multirotor.body.position);
    this.mode = { kind: "hover" };
    this.guidance = pos;
    this.guidanceVelocity = { x: 0, y: 0, z: 0 };
  }

  setVerticalDescent(rateMs: number): void {
    if (!Number.isFinite(rateMs) || rateMs <= 0) {
      throw new RangeError("rateMs must be positive");
    }
    this.mode = { kind: "descent", rateMs };
    this.guidance = toOps(this.core.multirotor.body.position);
  }

  /** Hover electrical power estimate (W) for gate energy checks pre-takeoff. */
  estimateHoverElectricalPowerW(): number {
    return electricalPowerW(hoverMechanicalPowerW(this.config), opsBatteryParams(this.demoMultiplier, true));
  }

  setControllerProfile(p: ControllerProfileId): void {
    this.profile = p;
    this.plant = {
      config: this.config,
      params: p === "tuned" ? this.paramsTuned : this.paramsDefault,
    };
  }

  /**
   * Set the mean wind (and OU gust sigma = `turbulence`) from now on. The
   * adapter owns its `DisturbanceParams`; ramping is done by the caller
   * (study runner / smoke script) calling this per step. The wind PRNG
   * state is preserved — params change, state does not.
   */
  injectWindOverride(g: { speedMs: number; directionDeg: number; turbulence: number }): void {
    if (this.disturbanceParams === null) return;
    const rad = (g.directionDeg * Math.PI) / 180;
    this.disturbanceParams = {
      ...this.disturbanceParams,
      wind: {
        ...this.disturbanceParams.wind,
        enabled: true,
        mean: [g.speedMs * Math.cos(rad), g.speedMs * Math.sin(rad), 0],
        gustSigma: [g.turbulence, g.turbulence, 0.3 * g.turbulence],
      },
    };
    this.core = { ...this.core, disturbanceParams: this.disturbanceParams };
  }

  private advanceGuidance(): Setpoint {
    const dt = this.dt;
    if (this.mode.kind === "hover") {
      this.guidanceVelocity = { x: 0, y: 0, z: 0 };
    } else if (this.mode.kind === "goto") {
      const t = this.mode.target;
      const dx = t.x - this.guidance.x;
      const dy = t.y - this.guidance.y;
      const dz = t.z - this.guidance.z;
      const dist = Math.hypot(dx, dy, dz);
      const stepLen = this.mode.cruiseSpeedMs * dt;
      if (dist <= stepLen) {
        this.guidance = t;
        this.guidanceVelocity = { x: 0, y: 0, z: 0 };
      } else {
        const s = stepLen / dist;
        this.guidance = {
          x: this.guidance.x + dx * s,
          y: this.guidance.y + dy * s,
          z: this.guidance.z + dz * s,
        };
        this.guidanceVelocity = {
          x: (dx / dist) * this.mode.cruiseSpeedMs,
          y: (dy / dist) * this.mode.cruiseSpeedMs,
          z: (dz / dist) * this.mode.cruiseSpeedMs,
        };
      }
    } else {
      const rate = this.mode.rateMs;
      // The guidance target goes 1 m below the ground plane: with the target
      // floored at exactly z=0 the position integral stalls the vehicle a
      // few cm above the plane and contact never triggers. The core plant
      // resolves penetration to z=0, so pressing the setpoint below ground
      // produces a firm touchdown; the caller stops descent mode on contact.
      this.guidance = {
        x: this.guidance.x,
        y: this.guidance.y,
        z: Math.max(-1, this.guidance.z - rate * dt),
      };
      this.guidanceVelocity = { x: 0, y: 0, z: this.guidance.z <= -1 ? 0 : -rate };
    }
    return {
      position: toCore(this.guidance),
      yaw: 0,
      velocity: toCore(this.guidanceVelocity),
    };
  }

  step(): WindbenchStepSnapshot {
    const setpoint = this.advanceGuidance();
    const result = simulateStep(this.core, this.plant, setpoint, this.dt);
    this.core = {
      multirotor: result.state,
      controller: result.controller,
      disturbance: result.disturbance,
      disturbanceParams: this.core.disturbanceParams,
      diagnostics: result.diagnostics,
      trueConfig: result.trueConfig,
    };
    this.stepCount += 1;

    this.lastThrustsN = result.state.motorSpeeds.map(
      (omega, i) => this.config.motors[i]!.kT * omega * omega,
    );
    let atCeiling = 0;
    for (let i = 0; i < result.lastMix.motorSpeeds.length; i++) {
      if (result.lastMix.motorSpeeds[i]! >= this.config.motors[i]!.maxOmega - 1e-9) atCeiling++;
    }
    this.lastSaturationPct = (100 * atCeiling) / Math.max(1, result.lastMix.motorSpeeds.length);
    if (result.diagnostics !== null) {
      this.lastWind = toOps(result.diagnostics.wind);
      this.lastSocPct = result.diagnostics.stateOfCharge * 100;
      this.lastPowerW = result.diagnostics.power;
    }
    this.lastContacted = result.contact;
    return this.currentSnapshot();
  }

  currentSnapshot(): WindbenchStepSnapshot {
    const body = this.core.multirotor.body;
    const euler = quatToEulerZYX(body.orientation);
    const target = this.guidanceTarget;
    return {
      simTimeSec: this.stepCount * this.dt,
      positionEnu: toOps(body.position),
      velocityEnu: toOps(body.velocity),
      eulerRad: toOps(euler),
      orientationQuat: body.orientation,
      motorThrustsN: this.lastThrustsN,
      motorSaturationPct: this.lastSaturationPct,
      windVectorEnu: this.lastWind,
      positionErrorM: Math.hypot(
        body.position[0]! - target.x,
        body.position[1]! - target.y,
        body.position[2]! - target.z,
      ),
      socPct: this.lastSocPct,
      powerW: this.lastPowerW,
      contacted: this.lastContacted,
    };
  }
}
