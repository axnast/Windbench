# Windbench roadmap

## Done

- **v1.0.0** — M1–M7: physics, airframe, cascade controller, viewer,
  disturbances, pre-registered M6 tuner and one-shot held-out benchmark.
- **v1.1.0** — Foundation: hash-identical hot-loop speed-up (+61% single
  thread), opt-in raw sensors, complementary filter and ES-EKF, shareable URLs,
  50 Hz spectra, Gamepad input, calibration dataset schema.
- **v1.2 M0–M4** — Pre-registered protocol, Dryden turbulence (validated,
  opt-in, default off), paired rejection harness, and the translational
  disturbance observer (opt-in, default off). The M4 gate **failed**; TDOB was
  evaluated and **not adopted**. Full result: `docs/v1.2-results.md`.

## Current state: v1.2 evaluated, gate failed

The release is **Dryden turbulence + evaluated TDOB**. Both remain opt-in and
default off; no v1.0/v1.1 artifact changed. **M5 (rotational INDI) is skipped**
per protocol §6. v1.2.1 is tagged at `cf7de7d` (v1.2.0 at `616b8f4`); the
held-out block remains unused.

| Item | Constraint | Outcome |
|---|---|---|
| Dryden turbulence | Opt-in, default off; literature-backed spectra; own PRNG stream; 100 Hz update, ZOH | Shipped |
| Translational disturbance observer | Opt-in, default off; consumes filtered specific force; position-loop feedforward | Shipped but not adopted: gate failed on dev seeds |
| Rotational INDI | Opt-in, default off; conditional on the M4 dev-seed gate | Skipped (gate failed) |
| Evaluation | Fresh pre-registered protocol (`docs/v1.2-protocol.md`), dev seeds 1–5 | Complete; A1/A2/A3/A4 failed, recorded as failures |
| Held-out seeds 2001–2020 | One shot only if a future attempt is authorised | Reserved, unused |

### Frozen non-goals for v1.2

- No aerodynamic torque sources: **flapping, inflow/vortex-ring, ground effect**
  are deferred until real calibration data exists, or must be shipped only as
  clearly labelled placeholder-only opt-in layers.
- No motor electrical model, propeller curves, or battery upgrade (v1.3).
- No change to the M6 cost, tuner dimensions, tuned gains, estimator defaults,
  benchmark scenario lists, or any v1.0/v1.1 frozen artifact.
- No re-tune of existing gains; no tuning or threshold change on 2001–2020.
- No Python runtime, no new dependency, no engine replacement.
- No rule or threshold was changed to make a failing cell pass.

## Next: v1.5 Ops (shipped as v1.5.0)

**Maintainer decision, dated 2026-12-14:** the dock-operations layer
("Ops") is **v1.5**. This supersedes the ordering in the earlier ladder
below: v1.3 (motor/battery fidelity) and v1.4 (MPC/LQR/RL) are **deferred,
not cancelled**, PX4/ArduPilot SITL moves to v1.6, multi-drone to v1.7, and
v2.0 is unchanged.

Phase 0 is complete: the pre-registered protocol is committed at
`docs/v1.5-ops-protocol.md` (frozen 2026-12-14 before calibration; G\* = 9 m/s;
held-out results in `docs/v1.5-storm-results.md`). Ground rules: `src/core/` untouched, all
FlytBase-derived constants stay labelled `DESIGN-CHOICE` until verified
against public docs (protocol §10), and no affiliation is claimed.

| Phase | Deliverable |
|---|---|
| 1. Engine | zones, router, battery wiring, failsafe FSM, dock lock, deterministic runtime tick |
| 2. Gate + agent | single safety gate, tool schema, presets, rule-based intent parser, voice input (LLM proxy deferred) |
| 3. Storm + visuals | pre-registered 20-seed storm study on seeds 3001–3020, audit/replay, `/ops` UI |
| 4. Outreach | README rewrite, demo GIF, maintainer message |

Seeds 3001–3020 are reserved for the v1.5 held-out storm study. They are
distinct from 2001–2020, which remain reserved and unused for a possible
TDOB attempt 2 (below). Seeds 3001–3020 were spent on the v1.5 held-out run
(2026-12-14) and are never re-run; `docs/v1.5-postmortem.md` explains the null
result (a 6° lock-tilt cap below the ~14.7° steady tilt at 9 m/s, and RTH/RTSL
routing to the 40 m task altitude).

**Phase 4 (outreach docs) complete 2026-12-14; merged to `main` (PR #1)
and live on Pages:** README Ops section (GIFs, headline null-result table,
Mermaid architecture, limitations), demo GIFs recorded (`docs/demo.gif`,
`docs/gifs/`), outreach message drafted
(draft kept maintainer-local, not tracked). Released as v1.5.0 (`ac89ae2`,
2026-12-14). Remaining: maintainer sends the message and completes the
human voice-in-Chrome sign-off.

## Attempt 2 (idea only, not authorised)

Prerequisites, in order, before any new run:

1. A **dated amendment** to `docs/v1.2-protocol.md`, written before any new
   evaluation, fixing A2's ill-posed comparison and stating that dev results
   were seen.
2. A **chatter limiter / cutoff-selection rule** written and frozen before the
   re-run (A4 currently fails 22/24 cells).
3. A **calm-wind gate** covering the calm + estimated-feedback A3 regression.
4. A **full dev re-run** on seeds 1–5 under the amended rules, reported as a
   second attempt with the original failure retained.
5. Only then, if authorised: seeds **2001–2020 exactly once**, with no tuning
   or threshold change on those seeds.

## Later (not committed)

- v1.3: motor/battery fidelity and real-world calibration from measured data
  (deferred behind v1.5 Ops; no release slot committed).
- v1.4: MPC/LQR/adaptive/RL; RL requires disjoint training/evaluation seeds
  (deferred behind v1.5 Ops; no release slot committed).
- v1.6: PX4/ArduPilot SITL + HITL with a pinned interface contract.
- v1.7: multi-drone formation/swarm/collision.
- v2.0: formal public benchmark programme.

The detailed, dependency-ordered ladder is kept in the maintainer's plan files;
this file records the committed public boundary only.
