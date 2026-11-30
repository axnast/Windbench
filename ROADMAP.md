# Windbench roadmap

## Done

- **v1.0.0** — M1–M7: physics, airframe, cascade controller, viewer,
  disturbances, pre-registered M6 tuner and one-shot held-out benchmark.
- **v1.1.0** — Foundation: hash-identical hot-loop speed-up (+61% single
  thread), opt-in raw sensors, complementary filter and ES-EKF, shareable URLs,
  50 Hz spectra, Gamepad input, calibration dataset schema.

## Current state: v1.2 M0 guardrails

M0 (byte-identity gate + this scope record) is in progress. **No v1.2 physics
code exists yet.** No threshold has been set, no evaluation has run, and no
held-out seed has been touched.

## Next: v1.2 — Wind and disturbance rejection

| Item | Constraint |
|---|---|
| Dryden turbulence | Opt-in, default off; literature-backed spectra; own PRNG stream; 100 Hz update, ZOH between |
| Translational disturbance observer | Opt-in, default off; consumes filtered specific force; position-loop feedforward |
| Rotational INDI | Opt-in, default off; **conditional** on the M4 dev-seed gate |
| Evaluation | Fresh **pre-registered protocol** (`docs/v1.2-protocol.md`) written **before** any threshold-setting run; held-out seeds **2001–2020**, one shot; never 1001–1020 |

### Frozen non-goals for v1.2

- No aerodynamic torque sources: **flapping, inflow/vortex-ring, ground effect**
  are deferred until real calibration data exists, or must be shipped only as
  clearly labelled placeholder-only opt-in layers.
- No motor electrical model, propeller curves, or battery upgrade (v1.3).
- No change to the M6 cost, tuner dimensions, tuned gains, estimator defaults,
  benchmark scenario lists, or any v1.0/v1.1 frozen artifact.
- No re-tune of existing gains; no new tuning on 2001–2020.
- No Python runtime, no new dependency, no engine replacement.

## Later (not committed)

- v1.3: motor/battery fidelity and real-world calibration from measured data.
- v1.4: MPC/LQR/adaptive/RL; RL requires disjoint training/evaluation seeds.
- v1.5: PX4/ArduPilot SITL → HITL with a pinned interface contract.
- v1.6: multi-drone formation/swarm/collision.
- v2.0: formal public benchmark programme.

The detailed, dependency-ordered ladder is kept in the maintainer's plan files;
this file records the committed public boundary only.
