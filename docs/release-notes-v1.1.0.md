# Windbench v1.1.0 — release notes (draft)

> Draft for the maintainer to publish. The annotated tag `v1.1.0` exists on
> `origin` and points at `ed24b72`. These notes were written after the tag; they
> are not part of the tagged tree.

## Theme

Foundation: a faster hash-identical core, opt-in raw sensing and estimation,
and observability tooling. **Every new layer is opt-in and off by default.**
Sensing Off reproduces the v1.0 path byte-for-byte.

## Highlights

- **Hot loop:** validation memo, precomputed rigid-body constants, cached mixer
  geometry and fewer per-step allocations. Single-thread `simulateStep`
  throughput improved from ~33,900 to ~54,500 steps/s (**+61%**, median of 5 on
  the reference laptop). Frozen M3 and disturbed-path digests are unchanged.
- **Raw sensors:** deterministic IMU, barometer, GPS and magnetometer streams
  with independent PRNG offsets, sample-and-hold and explicit `fresh` flags.
- **Estimators:** complementary filter and 15-state error-state EKF behind one
  pure interface. Frozen defaults and the evaluation rules are in
  `docs/estimation-protocol.md`.
- **Viewer:** shareable versioned URLs, a 50 Hz frequency spectrum panel,
  sensing-mode selectors, estimated overlays, and Gamepad/RC input with
  neutral-on-disconnect.
- **Calibration:** dataset schema, CSV templates, dependency-free validator and
  first metadata records with documented gaps.
- **Docs:** `estimation.md`, `estimation-protocol.md`, `viewer.md`, `perf.md`,
  architecture map and reproduction commands.

## Frozen evidence

All checked before and after: M3 digest, `hover.csv`, `flight.csv`,
`disturbance-quick.csv`, `benchmark --dev` CSV, default cost `1.000000000`,
dev-seed tuned-gain cost `0.122455498`, `data/tunedGains.json` SHA-256 and
`docs/results/benchmark-heldout.csv` SHA-256. **All identical.**

## Limitations

- Sensor sigmas are illustrative placeholders, not measured hardware data.
- The ES-EKF magnetometer update is a **small-angle yaw approximation** about
  body z, valid below the controller's 30° tilt limit.
- The complementary filter's accelerometer correction ignores linear
  acceleration; its gain is deliberately low (0.3) and it is slightly worse
  than truth feedback on dev seeds.
- **With the v1.0 tuned gains, estimated-state feedback degrades light-wind
  tracking by 1.79× (complementary) and 1.60× (ES-EKF) versus truth feedback.**
  That cell fails the 1.5× acceptance rule (Amendment A), partly because the
  truth baseline is small (0.12 m). All other tuned cells and all default-gain
  cells pass. The thresholds were set after the dev-seed results were seen;
  seeds 2001–2020 remain unused.
- No estimator tuning was performed; 2001–2020 remain reserved and unused.
- **No browser QA was performed by the agent.** Controls, URL state and Gamepad
  mapping are unit-tested, but visual/interactive sign-off is still required.
- Several existing >10 s tests were moved from the fast suite to `tests/slow`;
  CI owns `npm run test:slow`.

## What is next (not started)

v1.2 will be Dryden turbulence plus a disturbance observer/INDI, both opt-in
and default off, evaluated under a fresh pre-registered protocol with held-out
seeds 2001–2020. Aerodynamic effects (flapping, inflow/vortex ring, ground
effect) are deferred until real data exists or are labelled placeholder-only
opt-in layers.
