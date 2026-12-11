# Windbench v1.2.1 — release notes

**Status: patch release.** Collects the post-v1.2.0 review fixes. No protocol
rule, frozen artifact, tuned gain, cost weight or tuner dimension was changed;
both frozen digests remain byte-identical.

## Correctness

- Complementary-filter initialisation now rotates the measured specific force
  back onto world +z (it previously started a tilted first sample inverted);
  the ES-EKF already did this.
- Manual/gamepad setpoint advances by `velocity · dt` instead of adding a fixed
  0.2 s lookahead per frame (which made a 1 m/s stick move the target at 12 m/s
  at 60 fps).
- Shared URL state is validated structurally: full controller-params shape plus
  invariants and a magnitude bound, own-property mission lookup, finite
  seed/SoC fallbacks, 3-element setpoint, positive payload mass, null-safe
  sections and a hash-length cap. Malformed links now keep the defaults instead
  of crashing the viewer.
- A saved manual-mode link restores manual mode and its setpoint; mission links
  no longer replay a stale setpoint for one step.
- Bumpless `ki` changes preserve observer memory and last thrust; the runner
  carries the core's ground-contact observer reset.
- The M3-era RK4 scratch reuse exposed that `derivativesWithModel` returned the
  state's velocity array as the position derivative; derivatives now copy it.

## Metrics and math

- Rejection metrics are windowed: actuator activity no longer sums pre-window
  steps, and jitter is reported as Δω/dt (rad/s²) as the protocol defines. The
  published A4 figures predate this and should be regenerated before quoting.
- The Hann window is applied to the real samples before zero padding, so the
  spectrum panel is no longer tapered and normalised over the padding.
- Normalised cost terms are floored before `ln`, so a zero term can no longer
  collapse the geometric-mean cost to a "perfect" 0.

## Tooling and viewer

- Custom-airframe tuning without `--out` no longer overwrites
  `data/tunedGains.json`; airframe names are sanitised in generated paths.
- Autotune refuses to reset an existing checkpoint without `--force`, refuses
  to resume without one, and rejects in-flight jobs when a worker fails instead
  of hanging.
- `simulate`/`autotune` report an impossible airframe as "cannot hover".
- The hot-loop `--raw` flag now enables raw sensors; the rejection report
  aggregates over all seeds and no longer prints an off-run RMS it did not run;
  `stepMission` settling time is no longer 1000× too small; both disturbance
  windows share one flight.

## Performance

- Cached rigid-body model and mixer thrust limits per config identity, marked
  derived battery/payload configs validated, memoised payload-shifted configs,
  `validateOnce` in the remaining hot wrappers, inlined reaction torque, reused
  RK4 scratch state, reused the CMA-ES covariance factor, pooled worker threads
  in the batch scripts, and chunked the viewer ring buffer.
- Measured on this development machine: undisturbed hot loop 46.5k → 60.6k
  steps/s, disturbed 29.6k → 37.4k steps/s (environment-dependent, not a CI
  gate). The older 121k figure in `docs/perf.md` was not reproducible here.

## Verification

- Fast suite: 64 files, 521 passed / 1 skipped.
- Slow suite: 6 files, 17 passed.
- Typecheck (both tsconfigs) and `vite build`: green.
- Both frozen digests unchanged; demo trace hashes reproduce.
