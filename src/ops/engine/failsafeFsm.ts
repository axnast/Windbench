/**
 * Priority-arbitrated failsafe state machine (protocol §4.6).
 *
 * Data-driven from FAILSAFE_TABLE. Arbitration (DESIGN-CHOICE): a newly
 * triggered event with a strictly lower priority number preempts the active
 * action; equal/higher priority is suppressed (logged once per episode).
 * Fired failsafes latch until reset (flight end), except link-loss HOVER,
 * which clears when the link recovers. Link outages debounce over
 * `linkWaitTimeSec`; recovery before the wait logs
 * LINK_RECOVERED_BEFORE_TIMEOUT.
 */

import {
  DEFAULT_FAILSAFE_THRESHOLDS,
  failsafeRule,
  type ActiveFailsafe,
  type FailsafeEventId,
  type FailsafeInput,
  type FailsafeThresholds,
  type FailsafeUpdate,
} from "../types/failsafe";

const LINK_EVENTS: Readonly<Record<string, FailsafeEventId>> = {
  rc: "RC_LINK_LOSS",
  lte: "DRONE_LTE_LINK_LOSS",
  gcs: "GCS_LINK_LOSS",
};

export class FailsafeFsm {
  private readonly thresholds: FailsafeThresholds;
  private active: ActiveFailsafe | null = null;
  private windFilteredMs = 0;
  private readonly linkCounters: Record<"rc" | "lte" | "gcs", number> = {
    rc: 0,
    lte: 0,
    gcs: 0,
  };
  private readonly suppressedNotified = new Set<FailsafeEventId>();

  constructor(thresholds: FailsafeThresholds = DEFAULT_FAILSAFE_THRESHOLDS) {
    this.thresholds = thresholds;
  }

  get activeFailsafe(): ActiveFailsafe | null {
    return this.active;
  }

  get filteredWindMs(): number {
    return this.windFilteredMs;
  }

  /** Flight ended: clear latch, counters and filters. */
  reset(): void {
    this.active = null;
    this.windFilteredMs = 0;
    this.linkCounters.rc = 0;
    this.linkCounters.lte = 0;
    this.linkCounters.gcs = 0;
    this.suppressedNotified.clear();
  }

  update(input: FailsafeInput): FailsafeUpdate {
    const events: string[] = [];
    const t = this.thresholds;

    // Wind estimate: 1 s low-pass of the raw speed (labelled as an estimate).
    const alpha = 1 - Math.exp(-input.dt / t.windFilterTimeConstantSec);
    this.windFilteredMs += (input.windSpeedMs - this.windFilteredMs) * alpha;

    // Link debounce counters + recovery-before-timeout.
    const links: (readonly ["rc" | "lte" | "gcs", boolean])[] = [
      ["rc", input.rcLinkDown],
      ["lte", input.lteLinkDown],
      ["gcs", input.gcsLinkDown],
    ];
    for (const [name, down] of links) {
      if (down) {
        this.linkCounters[name] += input.dt;
      } else {
        if (this.linkCounters[name] > 0 && this.linkCounters[name] < t.linkWaitTimeSec) {
          events.push("LINK_RECOVERED_BEFORE_TIMEOUT");
        }
        this.linkCounters[name] = 0;
      }
    }

    const triggered = this.triggeredEvents(input);
    this.suppressedNotified.forEach((e) => {
      if (!triggered.includes(e)) this.suppressedNotified.delete(e);
    });

    // Link-loss HOVER clears on recovery (the one non-latching case).
    if (
      this.active !== null &&
      this.active.action === "HOVER" &&
      (this.active.event === LINK_EVENTS.rc ||
        this.active.event === LINK_EVENTS.lte ||
        this.active.event === LINK_EVENTS.gcs) &&
      !triggered.includes(this.active.event)
    ) {
      events.push(`CLEARED_${this.active.event}`);
      this.active = null;
    }

    if (triggered.length > 0) {
      // triggeredEvents returns priority order; the head is the strongest.
      const head = triggered[0]!;
      const rule = failsafeRule(head);
      if (this.active === null) {
        this.active = { event: head, priority: rule.priority, action: rule.defaultAction };
        events.push(`FIRED_${head}`);
      } else if (head !== this.active.event && rule.priority < this.active.priority) {
        events.push(`PREEMPTED_BY_${head}`);
        this.active = { event: head, priority: rule.priority, action: rule.defaultAction };
      }
      // Every other triggered event weaker than the active one is suppressed
      // (logged once per episode), even when the active event still triggers.
      for (const e of triggered) {
        if (
          e !== this.active.event &&
          failsafeRule(e).priority > this.active.priority &&
          !this.suppressedNotified.has(e)
        ) {
          events.push("SUPPRESSED_BY_ACTIVE_FAILSAFE");
          this.suppressedNotified.add(e);
        }
      }
    }

    return { active: this.active, events, windFilteredMs: this.windFilteredMs };
  }

  private triggeredEvents(input: FailsafeInput): FailsafeEventId[] {
    const t = this.thresholds;
    const out: FailsafeEventId[] = [];
    if (input.socPct <= t.criticalBatterySocPct) out.push("CRITICAL_BATTERY");
    if (input.plSearchSec !== null && input.plSearchSec > t.precisionLandingTimeoutSec) {
      out.push("PRECISION_LANDING_TIMEOUT");
    }
    if (input.socPct <= t.lowBatterySocPct) out.push("LOW_BATTERY");
    if (this.windFilteredMs > t.highWindSpeedMs) out.push("HIGH_WIND_SPEED");
    if (input.rainFault) out.push("HEAVY_RAINFALL");
    if (this.linkCounters.rc > t.linkWaitTimeSec) out.push("RC_LINK_LOSS");
    // LTE suppression: a prioritized mission with a healthy RC link wins.
    const lteSuppressed = input.prioritizeMission && input.rcLinkHealthy;
    if (!lteSuppressed && this.linkCounters.lte > t.linkWaitTimeSec) {
      out.push("DRONE_LTE_LINK_LOSS");
    }
    if (input.flightActive && this.linkCounters.gcs > t.linkWaitTimeSec) {
      out.push("GCS_LINK_LOSS");
    }
    return out;
  }
}
