# Windbench roadmap

## Done

- **v1.0.0** — M1–M7: physics, airframe, cascade controller, viewer,
  disturbances, pre-registered M6 tuner and one-shot held-out benchmark.
- **v1.1.0** — Foundation: hash-identical hot-loop speed-up (+61% single
  thread), opt-in raw sensors, complementary filter and ES-EKF, shareable URLs,
  50 Hz spectra, Gamepad input, calibration dataset schema.

## Current state: paused after v1.1

**v1.2 has not been started.**

## Next: v1.2 — Wind and disturbance rejection

| Item | Constraint |
|---|---|
| Dryden turbulence | Opt-in, default off; literature-backed spectra |
| Disturbance observer / INDI | Opt-in, default off; consumes the v1.1 estimator interface |
| Evaluation | Fresh **pre-registered protocol**; held-out seeds **2001–2020**; never 1001–1020 |

Aerodynamic effects — **flapping, inflow/vortex-ring and ground effect** — are
**deferred** until real calibration data exists, or must be shipped only as
clearly labelled placeholder-only opt-in layers. They are not part of the v1.2
dryden/observer gate.

## Later (not committed)

- v1.3: motor/battery fidelity and real-world calibration from measured data.
- v1.4: MPC/LQR/adaptive/RL; RL requires disjoint training/evaluation seeds.
- v1.5: PX4/ArduPilot SITL → HITL with a pinned interface contract.
- v1.6: multi-drone formation/swarm/collision.
- v2.0: formal public benchmark programme.

The detailed, dependency-ordered ladder is kept in the maintainer's plan files;
this file records the committed public boundary only.
