/**
 * Deterministic ops runtime (protocol §4.8): one fixed tick that reads the
 * last snapshot, updates wind filter/battery/links, evaluates zones and the
 * failsafe FSM, drains the (already-approved) command queue, plans the next
 * setpoint, updates the dock, steps the core, and appends audit events.
 *
 * The safety gate (Phase 2) will sit in front of `submit()`; in Phase 1 the
 * runtime itself enforces the fail-closed zone rules (no zone feed, dock
 * outside geofence, dock inside NFZ) as defense in depth. Runtime fence/NFZ
 * enforcement also runs independently of any command screening.
 */

import { defaultSiteAirspace, type SiteAirspaceConfig, type Vec3 } from "../types/airspace";
import type { CommandSource, OpsCommand } from "../types/commands";
import type { GateDecision, GtlOutsideFencePolicy } from "../types/gate";
import { SafetyGate } from "./safetyGate";
import { opsBatteryParams, electricalPowerW } from "./batteryAdapter";
import type { FailsafeAction } from "../types/failsafe";
import { CoreAdapter, type ControllerProfileId, type WindbenchStepSnapshot } from "./coreAdapter";
import { DEFAULT_DOCK_CONFIG, DockController } from "./dockController";
import { FailsafeFsm } from "./failsafeFsm";
import { routeNfz } from "./nfzRouter";
import { distToZone } from "./geometry";
import { enforcedZones } from "../types/airspace";
import { evaluateDockPlacement, zoneFeedMissing } from "./zones";
import { FNV_OFFSET_BASIS, fnv1a64 } from "./auditLog";

export type FlightState =
  | "DOCKED"
  | "TAKEOFF"
  | "MISSION"
  | "GTL"
  | "HOVER"
  | "RTH"
  | "RTSL"
  | "PL_SEARCH"
  | "PL_DESCENT"
  | "DOCK_CLOSING"
  | "LAND_IN_PLACE"
  | "LANDED_SAFE_POINT";

export interface RuntimeFaults {
  rainFault: boolean;
  rcLinkDown: boolean;
  lteLinkDown: boolean;
  gcsLinkDown: boolean;
  prioritizeMission: boolean;
}

export interface OpsRuntimeOptions {
  readonly demoMultiplier?: number;
  readonly profile?: ControllerProfileId;
  readonly seed?: number;
  readonly gtlOutsideFencePolicy?: GtlOutsideFencePolicy;
  readonly knownMissionIds?: readonly string[];
}

export interface RuntimeEvent {
  readonly tSim: number;
  readonly type: string;
}

const AIRBORNE_STATES: ReadonlySet<FlightState> = new Set([
  "TAKEOFF", "MISSION", "GTL", "HOVER", "RTH", "RTSL", "PL_SEARCH", "PL_DESCENT",
]);

export class OpsRuntime {
  readonly adapter: CoreAdapter;
  readonly dock: DockController;
  readonly fsm = new FailsafeFsm();
  readonly site: SiteAirspaceConfig;
  readonly gate: SafetyGate;
  private readonly demoMultiplier: number;
  private readonly knownMissionIds: readonly string[];

  private flightState: FlightState = "DOCKED";
  private snapshot: WindbenchStepSnapshot;
  private readonly queue: OpsCommand[] = [];
  private pendingGoto: Extract<OpsCommand, { kind: "goto" }> | null = null;
  private takeoffDestination: Vec3 | null = null;
  private routeQueue: Vec3[] = [];
  private routeSpeedMs = 5;
  private routeFinal: Vec3 | null = null;
  private afterRoute: "HOVER" | "PL_SEARCH" | "SAFE_POINT" = "HOVER";
  private commandedTarget: Vec3 | null = null;
  private descentRateMs = 0.5;
  private landTerminal: "safe" | "inplace" = "inplace";
  private faults: RuntimeFaults = {
    rainFault: false,
    rcLinkDown: false,
    lteLinkDown: false,
    gcsLinkDown: false,
    prioritizeMission: false,
  };
  private lastActiveEvent: string | null = null;
  private events: RuntimeEvent[] = [];
  private peakErrorM = 0;
  private submitted: { readonly tSim: number; readonly source: CommandSource; readonly command: OpsCommand }[] = [];
  private hashState: bigint = FNV_OFFSET_BASIS;

  constructor(site: SiteAirspaceConfig = defaultSiteAirspace(), options: OpsRuntimeOptions = {}) {
    this.site = site;
    this.gate = new SafetyGate({ gtlOutsideFencePolicy: options.gtlOutsideFencePolicy ?? "reject" });
    this.demoMultiplier = options.demoMultiplier ?? 1;
    this.knownMissionIds = options.knownMissionIds ?? [];
    this.adapter = new CoreAdapter({ demoMultiplier: this.demoMultiplier });
    // The lock attitude gate is derived from the plant envelope (postmortem F1).
    this.dock = new DockController(DEFAULT_DOCK_CONFIG, this.adapter.envelope);
    this.adapter.reset(options.seed ?? 1);
    this.adapter.setControllerProfile(options.profile ?? "default");
    this.snapshot = this.adapter.currentSnapshot();
  }

  get state(): FlightState {
    return this.flightState;
  }

  get currentSnapshot(): WindbenchStepSnapshot {
    return this.snapshot;
  }

  get log(): readonly RuntimeEvent[] {
    return this.events;
  }

  /** Queue an already-approved command; applied at the next tick's drain step. */
  submit(command: OpsCommand): void {
    this.queue.push(command);
  }

  /**
   * The gated entry point (Phase 2): every external command — UI, voice,
   * LLM, alarm, preset — goes through the safety gate here. Blocked
   * commands are logged and never queued (no setpoint change follows).
   */
  submitCommand(command: OpsCommand, source: CommandSource = "ui"): GateDecision {
    const snap = this.snapshot;
    const cruisePowerW =
      snap.powerW > 0
        ? electricalPowerW(snap.powerW, opsBatteryParams(1, true))
        : this.adapter.estimateHoverElectricalPowerW();
    const decision = this.gate.evaluate(command, source, {
      site: this.site,
      tSim: snap.simTimeSec,
      position: { x: snap.positionEnu.x, y: snap.positionEnu.y },
      flightState: this.flightState,
      activeFailsafe: this.fsm.activeFailsafe,
      socPct: snap.socPct,
      cruisePowerW,
      // Unscaled pack: checkEnergyFeasibility applies demoMultiplier to the
      // need side exactly once. (Passing the demo-scaled pack here would
      // apply the multiplier twice.)
      batteryParams: opsBatteryParams(1, true),
      demoMultiplier: this.demoMultiplier,
      knownMissionIds: this.knownMissionIds,
    });
    this.logEvent(snap.simTimeSec, `GATE_${decision.code}`);
    if (decision.allowed) {
      const accepted = decision.sanitized ?? command;
      this.queue.push(accepted);
      this.submitted.push({ tSim: snap.simTimeSec, source, command: accepted });
    }
    return decision;
  }

  setFaults(faults: Partial<RuntimeFaults>): void {
    this.faults = { ...this.faults, ...faults };
  }

  /**
   * Simulation-control tool (not a drone command; bypasses the gate by
   * design, logged). Only works while docked.
   */
  switchController(profile: ControllerProfileId): boolean {
    if (this.flightState !== "DOCKED") {
      this.logEvent(this.snapshot.simTimeSec, "SWITCH_CONTROLLER_BLOCKED_NOT_DOCKED");
      return false;
    }
    this.adapter.setControllerProfile(profile);
    this.logEvent(this.snapshot.simTimeSec, `CONTROLLER_PROFILE_${profile.toUpperCase()}`);
    return true;
  }

  injectWindOverride(g: { speedMs: number; directionDeg: number; turbulence: number }): void {
    this.adapter.injectWindOverride(g);
  }

  reset(seed: number): void {
    this.adapter.reset(seed);
    this.fsm.reset();
    this.dock.reset();
    this.flightState = "DOCKED";
    this.queue.length = 0;
    this.pendingGoto = null;
    this.takeoffDestination = null;
    this.faults = {
      rainFault: false,
      rcLinkDown: false,
      lteLinkDown: false,
      gcsLinkDown: false,
      prioritizeMission: false,
    };
    this.routeQueue = [];
    this.routeFinal = null;
    this.commandedTarget = null;
    this.lastActiveEvent = null;
    this.events = [];
    this.peakErrorM = 0;
    this.submitted = [];
    this.hashState = FNV_OFFSET_BASIS;
    this.snapshot = this.adapter.currentSnapshot();
  }

  /** Approved commands with submission sim-times (audit/replay, §6). */
  get commandLog(): readonly { readonly tSim: number; readonly source: CommandSource; readonly command: OpsCommand }[] {
    return this.submitted;
  }

  /** FNV-1a hash over quantized state sampled every 10th step (hex). */
  get sampledStateHash(): string {
    return this.hashState.toString(16).padStart(16, "0");
  }

  /** Remaining planned route points (for visualisation). */
  get routePoints(): readonly Vec3[] {
    return this.routeQueue;
  }

  /** Telemetry report for the agent surface (protocol §5.3). */
  telemetryReport(): {
    readonly positionErrorM: number;
    readonly peakOvershootM: number;
    readonly socPct: number;
    readonly motorSaturationPct: number;
    readonly activeFailsafe: string | null;
    readonly nearestNfzDistM: number;
    readonly flightState: FlightState;
    readonly controllerProfile: ControllerProfileId;
  } {
    const { nfzs } = enforcedZones(this.site);
    const p = { x: this.snapshot.positionEnu.x, y: this.snapshot.positionEnu.y };
    let nearest = Number.POSITIVE_INFINITY;
    for (const z of nfzs) nearest = Math.min(nearest, distToZone(p, z));
    return {
      positionErrorM: this.snapshot.positionErrorM,
      peakOvershootM: this.peakErrorM,
      socPct: this.snapshot.socPct,
      motorSaturationPct: this.snapshot.motorSaturationPct,
      activeFailsafe: this.fsm.activeFailsafe?.event ?? null,
      nearestNfzDistM: Number.isFinite(nearest) ? nearest : 0,
      flightState: this.flightState,
      controllerProfile: this.adapter.controllerProfile,
    };
  }

  /** Run `count` ticks; returns the final snapshot. */
  runSteps(count: number): WindbenchStepSnapshot {
    let snap = this.snapshot;
    for (let i = 0; i < count; i++) snap = this.tick();
    return snap;
  }

  tick(): WindbenchStepSnapshot {
    const dt = this.adapter.dt;
    const snap = this.snapshot;

    // (4) Zone proximity flags from the last snapshot.
    const pos2 = { x: snap.positionEnu.x, y: snap.positionEnu.y };

    // (5) Failsafe FSM (includes wind filter §4.8.2 and link counters §4.8.3).
    const windSpeed = Math.hypot(snap.windVectorEnu.x, snap.windVectorEnu.y);
    const fsmOut = this.fsm.update({
      dt,
      socPct: snap.socPct,
      windSpeedMs: windSpeed,
      rainFault: this.faults.rainFault,
      rcLinkDown: this.faults.rcLinkDown,
      lteLinkDown: this.faults.lteLinkDown,
      gcsLinkDown: this.faults.gcsLinkDown,
      prioritizeMission: this.faults.prioritizeMission,
      rcLinkHealthy: !this.faults.rcLinkDown,
      flightActive: AIRBORNE_STATES.has(this.flightState),
      plSearchSec: this.dock.inPrecisionSearch ? this.dock.searchSeconds : null,
    });
    for (const e of fsmOut.events) this.logEvent(snap.simTimeSec, e);
    const activeKey = fsmOut.active ? `${fsmOut.active.event}:${fsmOut.active.action}` : null;
    if (activeKey !== null && activeKey !== this.lastActiveEvent) {
      this.lastActiveEvent = activeKey;
      this.executeOverride(fsmOut.active!.action, snap.simTimeSec);
    } else if (activeKey === null) {
      this.lastActiveEvent = null;
    }

    // Runtime fence/NFZ enforcement (independent of the gate).
    this.enforceZonesRuntime(pos2, snap.simTimeSec);

    // (6) Drain the approved-command queue.
    while (this.queue.length > 0) {
      const cmd = this.queue.shift()!;
      this.applyCommand(cmd, snap.simTimeSec);
    }

    // (7) Planner: turn flight state into a setpoint.
    this.plan(snap);

    // (8) Dock controller. The attitude gate is derived from the plant
    // envelope at the *estimated* wind (FSM low-pass), never the true wind.
    this.dock.update(dt, {
      horizontalErrorM: Math.hypot(
        snap.positionEnu.x - this.site.dockPosition.x,
        snap.positionEnu.y - this.site.dockPosition.y,
      ),
      rollRad: snap.eulerRad.x,
      pitchRad: snap.eulerRad.y,
      altitudeM: snap.positionEnu.z,
      windEstimateMs: this.fsm.filteredWindMs,
    });

    // (9) One core step; (10) audit events already appended above.
    this.snapshot = this.adapter.step();
    if (this.snapshot.positionErrorM > this.peakErrorM) {
      this.peakErrorM = this.snapshot.positionErrorM;
    }
    const stepCount = Math.round(this.snapshot.simTimeSec / dt);
    if (stepCount % 10 === 0) {
      const s = this.snapshot;
      this.hashState = fnv1a64(
        `${s.positionEnu.x.toFixed(6)},${s.positionEnu.y.toFixed(6)},${s.positionEnu.z.toFixed(6)},` +
          `${s.velocityEnu.x.toFixed(6)},${s.velocityEnu.y.toFixed(6)},${s.velocityEnu.z.toFixed(6)},` +
          `${s.socPct.toFixed(6)}|${this.flightState};`,
        this.hashState,
      );
    }
    return this.snapshot;
  }

  // -- internals -----------------------------------------------------------

  private logEvent(tSim: number, type: string): void {
    this.events.push({ tSim, type });
  }

  private enforceZonesRuntime(pos2: { x: number; y: number }, tSim: number): void {
    const state = this.flightState;
    if (state !== "GTL" && state !== "MISSION") return;
    const { geofence, nfzs } = enforcedZones(this.site);
    for (const zone of nfzs) {
      if (distToZone(pos2, zone) <= 0) {
        this.logEvent(tSim, "RUNTIME_NFZ_ENTRY_ABORT_RTH");
        this.executeOverride("RTH", tSim);
        return;
      }
    }
    if (geofence !== null) {
      const d = distToZone(pos2, geofence);
      if (d > 0) {
        this.logEvent(tSim, "RUNTIME_GEOFENCE_EXIT_ABORT_RTH");
        this.executeOverride("RTH", tSim);
      } else if (d > -3) {
        this.logEvent(tSim, "RUNTIME_FENCE_PROXIMITY_ABORT_RTH");
        this.executeOverride("RTH", tSim);
      }
    }
  }

  private applyCommand(cmd: OpsCommand, tSim: number): void {
    if (cmd.kind === "override") {
      this.executeOverride(cmd.action, tSim);
      return;
    }
    if (cmd.kind === "patrol") {
      this.logEvent(tSim, "PATROL_NOT_IMPLEMENTED_PHASE1");
      return;
    }
    // goto
    if (this.flightState === "DOCKED") {
      if (zoneFeedMissing(this.site)) {
        this.logEvent(tSim, "BLOCKED_ZONE_FEED_MISSING");
        return;
      }
      const placement = evaluateDockPlacement(this.site);
      if (placement.dockOutsideGeofence) {
        this.logEvent(tSim, "BLOCKED_DOCK_OUTSIDE_GEOFENCE");
        return;
      }
      if (placement.dockInNfz) {
        this.logEvent(tSim, "BLOCKED_DOCK_IN_NFZ");
        return;
      }
      this.pendingGoto = cmd;
      this.dock.requestOpen();
      this.logEvent(tSim, "GOTO_ACCEPTED");
      return;
    }
    if (AIRBORNE_STATES.has(this.flightState)) {
      this.startRouteTo(cmd.target, cmd.speedMs, "HOVER", tSim);
      this.flightState = "GTL";
    }
  }

  private executeOverride(action: FailsafeAction, tSim: number): void {
    const airborne = AIRBORNE_STATES.has(this.flightState);
    this.logEvent(tSim, `OVERRIDE_${action}`);
    this.routeFinal = null;
    if (action === "NO_ACTION" || !airborne) return;
    if (action === "HOVER") {
      this.routeQueue = [];
      this.adapter.setHoverHold();
      this.commandedTarget = null;
      this.flightState = "HOVER";
      return;
    }
    if (action === "LAND") {
      this.landTerminal = "inplace";
      this.descentRateMs = 0.8;
      this.adapter.setVerticalDescent(this.descentRateMs);
      this.commandedTarget = null;
      this.flightState = "LAND_IN_PLACE";
      return;
    }
    if (action === "RTH") {
      const dock = this.site.dockPosition;
      // Postmortem F2: fly at the current altitude, not the task altitude.
      // Climbing to 40 m made PL_SEARCH start ~37 m above its 3 m target.
      const ok = this.startRouteTo(
        { x: dock.x, y: dock.y, z: this.snapshot.positionEnu.z },
        5,
        "PL_SEARCH",
        tSim,
      );
      if (!ok) {
        this.logEvent(tSim, "NO_ROUTE_HOVER");
        this.adapter.setHoverHold();
        this.flightState = "HOVER";
        return;
      }
      this.flightState = "RTH";
      this.dock.exitPrecisionSearch();
      return;
    }
    // RTSL
    const sp = this.site.safeLandingPoint;
    // Postmortem F2: same defect as RTH — route at the current altitude so
    // RTSL does not climb back to the task altitude before the in-place descent.
    const ok = this.startRouteTo(
      { x: sp.x, y: sp.y, z: this.snapshot.positionEnu.z },
      5,
      "SAFE_POINT",
      tSim,
    );
    if (!ok) {
      this.logEvent(tSim, "NO_ROUTE_HOVER");
      this.adapter.setHoverHold();
      this.flightState = "HOVER";
      return;
    }
    this.flightState = "RTSL";
  }

  private startRouteTo(target: Vec3, speedMs: number, after: typeof this.afterRoute, tSim: number): boolean {
    const snap = this.snapshot;
    const route = routeNfz(
      { x: snap.positionEnu.x, y: snap.positionEnu.y },
      { x: target.x, y: target.y },
      this.site,
    );
    if (!route.found) {
      this.logEvent(tSim, "NO_ROUTE");
      return false;
    }
    this.routeQueue = route.waypoints.map((w) => ({ x: w.x, y: w.y, z: target.z }));
    if (this.routeQueue.length === 0) this.routeQueue = [target];
    this.routeFinal = target;
    this.routeSpeedMs = speedMs;
    this.afterRoute = after;
    this.commandedTarget = null;
    this.logEvent(tSim, `ROUTE_PLANNED_${route.waypoints.length}_SEGMENTS`);
    return true;
  }

  private commandGuidance(target: Vec3, speedMs: number): void {
    if (
      this.commandedTarget === null ||
      this.commandedTarget.x !== target.x ||
      this.commandedTarget.y !== target.y ||
      this.commandedTarget.z !== target.z
    ) {
      this.adapter.setPositionSetpoint(target, speedMs);
      this.commandedTarget = target;
    }
  }

  private plan(snap: WindbenchStepSnapshot): void {
    const dock = this.site.dockPosition;
    const horizTo = (x: number, y: number) =>
      Math.hypot(snap.positionEnu.x - x, snap.positionEnu.y - y);

    switch (this.flightState) {
      case "DOCKED": {
        if (this.pendingGoto !== null && this.dock.isOpen) {
          const cmd = this.pendingGoto;
          this.pendingGoto = null;
          this.takeoffDestination = cmd.target;
          this.routeSpeedMs = cmd.speedMs;
          this.flightState = "TAKEOFF";
          this.commandGuidance(
            { x: dock.x, y: dock.y, z: cmd.target.z },
            Math.min(cmd.speedMs, 5),
          );
          this.logEvent(snap.simTimeSec, "TAKEOFF");
        }
        break;
      }
      case "TAKEOFF": {
        const targetZ = this.takeoffDestination?.z ?? this.site.limits.safeTakeoffAltM;
        if (Math.abs(snap.positionEnu.z - targetZ) < 0.75 && horizTo(dock.x, dock.y) < 1.5) {
          const dest = this.takeoffDestination;
          if (dest !== null) {
            this.takeoffDestination = null;
            if (this.startRouteTo(dest, this.routeSpeedMs, "HOVER", snap.simTimeSec)) {
              this.flightState = "GTL";
            } else {
              this.adapter.setHoverHold();
              this.flightState = "HOVER";
            }
          }
        }
        break;
      }
      case "GTL":
      case "MISSION":
      case "RTH":
      case "RTSL": {
        if (this.routeQueue.length === 0) {
          this.onRouteComplete(snap);
          break;
        }
        const wp = this.routeQueue[0]!;
        const isFinal = this.routeQueue.length === 1;
        this.commandGuidance(wp, this.routeSpeedMs);
        // Final-approach reach is wider than en-route reach: in wind the
        // drone station-keeps around the guidance point rather than
        // sitting on it (arrival gate + search handle the rest).
        const reach = !isFinal ? 1.0 : this.afterRoute === "PL_SEARCH" ? 4.0 : this.afterRoute === "SAFE_POINT" ? 2.5 : 1.0;
        // Altitude is only checked en-route and for hover targets; final
        // RTH/RTSL arrival is horizontal (search/descent phases own z).
        const zOk = isFinal && this.afterRoute !== "HOVER" ? true : Math.abs(snap.positionEnu.z - wp.z) < 2.5;
        if (horizTo(wp.x, wp.y) < reach && zOk) {
          this.routeQueue.shift();
          this.commandedTarget = null;
          if (this.routeQueue.length === 0) this.onRouteComplete(snap);
        }
        break;
      }
      case "PL_SEARCH": {
        this.commandGuidance(
          { x: dock.x, y: dock.y, z: this.dock.configValues.searchAltitudeM },
          3,
        );
        if (this.dock.precisionLocked) {
          this.flightState = "PL_DESCENT";
          this.descentRateMs = this.dock.configValues.descentRateMs;
          this.adapter.setVerticalDescent(this.descentRateMs);
          this.commandedTarget = null;
          this.logEvent(snap.simTimeSec, "PL_LOCK_DESCENT");
        }
        break;
      }
      case "PL_DESCENT": {
        if (snap.contacted) {
          this.flightState = "DOCK_CLOSING";
          this.dock.exitPrecisionSearch();
          this.dock.requestClose();
          this.logEvent(snap.simTimeSec, "DOCK_LANDING_CONTACT");
        }
        break;
      }
      case "DOCK_CLOSING": {
        if (this.dock.enclosureState === "CLOSED") {
          this.flightState = "DOCKED";
          this.fsm.reset();
          this.lastActiveEvent = null;
          this.logEvent(snap.simTimeSec, "DOCKED");
        }
        break;
      }
      case "LAND_IN_PLACE": {
        if (snap.contacted) {
          const { nfzs } = enforcedZones(this.site);
          const inNfz = nfzs.some(
            (z) => distToZone({ x: snap.positionEnu.x, y: snap.positionEnu.y }, z) <= 0,
          );
          this.logEvent(
            snap.simTimeSec,
            inNfz && this.landTerminal === "inplace"
              ? "LANDED_IN_NFZ_EMERGENCY"
              : "LANDED_SAFE_POINT",
          );
          this.flightState = "LANDED_SAFE_POINT";
          this.fsm.reset();
          this.lastActiveEvent = null;
        }
        break;
      }
      default:
        break;
    }
  }

  private onRouteComplete(snap: WindbenchStepSnapshot): void {
    const final = this.routeFinal;
    if (final === null) return;
    const err = Math.hypot(
      snap.positionEnu.x - final.x,
      snap.positionEnu.y - final.y,
      snap.positionEnu.z - final.z,
    );
    if (this.afterRoute === "HOVER" && err > 1.0) {
      // Not actually there (wind); re-command the final point.
      this.routeQueue = [final];
      this.commandGuidance(final, this.routeSpeedMs);
      return;
    }
    if (this.afterRoute === "HOVER") {
      this.routeFinal = null;
      this.flightState = "HOVER";
      this.adapter.setHoverHold();
      this.commandedTarget = null;
      this.logEvent(snap.simTimeSec, "HOVER_AT_TARGET");
    } else if (this.afterRoute === "PL_SEARCH") {
      const dock = this.site.dockPosition;
      if (this.dock.arrivedAtDock(Math.hypot(snap.positionEnu.x - dock.x, snap.positionEnu.y - dock.y))) {
        this.routeFinal = null;
        this.flightState = "PL_SEARCH";
        this.dock.enterPrecisionSearch();
        this.commandGuidance(
          { x: dock.x, y: dock.y, z: this.dock.configValues.searchAltitudeM },
          3,
        );
        this.logEvent(snap.simTimeSec, "PL_SEARCH_START");
      } else {
        this.routeQueue = [final];
        this.commandGuidance(final, this.routeSpeedMs);
      }
    } else {
      // SAFE_POINT reached: descend in place.
      this.routeFinal = null;
      this.landTerminal = "safe";
      this.descentRateMs = 0.8;
      this.adapter.setVerticalDescent(this.descentRateMs);
      this.commandedTarget = null;
      this.flightState = "LAND_IN_PLACE";
      this.logEvent(snap.simTimeSec, "RTSL_DESCENT");
    }
  }
}
