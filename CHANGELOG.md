# Changelog

All notable changes to Windbench. Releases are tagged `vX.Y.Z` and also
published under the repository's Releases sidebar. Detailed notes live in
`docs/release-notes-*.md` and `docs/v1.5-*.md`.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versions follow semantic versioning.

## [Unreleased]

- **`docs/v1.5-postmortem.md`** — re-analysis of the v1.5 storm null result:
  the 6° lock-tilt cap is below the ~14.7° steady tilt required at 9 m/s (lock
  unreachable at any gain); RTH/RTSL climb to the 40 m task altitude so search
  starts ~35 m above its target; `HIGH_WIND_SPEED` (12 m/s) sits above the
  calibrated gust (9 m/s); 4/40 runs never terminated. No number in the frozen
  result changes; seeds 3001–3020 were not re-run.
- **`npm run ops:diagnose`** — dev-seed (1–20) storm diagnostic: RTH/search
  altitude, min search error, peak tilt vs the lock cap. Refuses held-out seeds.
- **Ops: envelope-derived lock tilt gate** (postmortem F1). The fixed 6° cap is
  replaced by `envelopeTilt(windEstimate) + 2°`, floored at 6°, computed from
  the committed plant (`src/ops/engine/envelope.ts`). The wind input is the
  failsafe FSM 1 s low-pass, never the true wind. 9 m/s → 16.7° gate.
- **Ops: RTH/RTSL fly at the current altitude** (postmortem F2), not the 40 m
  task altitude. Dev seeds 1–14: peak altitude 39.8 → 20.3 m, 300 s-cap
  timeouts 6 → 3, seed 4 now docks.
- **`docs/v1.5-ops-revisions.md`** — what changed, what did not (threshold
  loosening buys no further dockings), and the protocol consequences.
- **v1.5.1 storm study (pre-registered, fresh block 4001–4020).**
  `docs/v1.5.1-ops-protocol.md` frozen 2026-12-30 before any held-out run;
  calibration re-derived G\* = 9 m/s on dev seeds 1–5. Held-out: default 0/20,
  tuned 5/20 dock landings, all 5 discordant pairs favouring tuned, exact
  McNemar p = 0.0625 → **null by the pre-registered rule** (threshold p < 0.05).
  Seeds 4001–4020 now spent; 2001–2020 still reserved. Results:
  `docs/v1.5.1-storm-results.md`.
- **`npm run storm:calibrate:v151` / `storm:study:v151`** — the v1.5.1
  calibration and one-shot held-out runner (lock-guarded).
- **v1.5.2 storm study (pre-registered, fresh block 5001–5100, n = 100).**
  Same question and rules as v1.5.1, sized to resolve its power limit.
  Held-out: default 0/100, tuned 15/100 dock landings; 15 discordant pairs all
  favouring tuned; exact McNemar **p = 0.000061 → supported**. 0 NFZ entries,
  0 geofence breaches, replay bit-identical. Seeds 5001–5100 now spent.
  Results: `docs/v1.5.2-storm-results.md`; `npm run storm:study:v152`.
- Dependency and CI maintenance only (no behaviour change).

## [1.5.0] — 2026-12-14

**Ops** — a dock-operations layer over the unchanged core (`src/core/` untouched).

### Added

- **Engine** (`src/ops/`): airspace zones with geo-projection and geometry,
  visibility-graph NFZ router, core battery wiring, 8-event priority failsafe
  FSM, dock enclosure + precision lock with safe-point fallback, deterministic
  `OpsRuntime` tick with runtime zone enforcement.
- **Safety gate + agent**: single deterministic chokepoint (`SafetyGate`) that
  collects all violations (34 adversarial gate cases + seeded property test),
  alarm parser, 6-tool schema, rule-based intent parser with site registry and
  friendly place aliases, Web Speech voice input with explicit mic-permission
  request, text fallback.
- **Pre-registered storm study**: protocol frozen before calibration
  (`docs/v1.5-ops-protocol.md`, G\* = 9 m/s); held-out seeds 3001–3020 run once
  under lock (`docs/results/storm-heldout.lock.json`). **Null primary result:**
  dock landings 0/20 vs 0/20, exact McNemar p = 1.0; 28/40 safe-point landings,
  2 crashes, zero NFZ entries and zero geofence breaches. Full tables:
  `docs/v1.5-storm-results.md`.
- **Audit and replay**: hash-chained command log (FNV-1a), bit-identical replay
  verified in the slow suite and inside the study run.
- **`/ops` page**: animated 3D scene with in-scene zone labels, dark theme,
  HUD, fault toggles, gate log, audit export/verify, four presets, demo GIFs
  (`docs/demo.gif`, `docs/gifs/`).
- Directory entry `ops/index.html` so `/ops`, `/ops/` and `/ops.html` all
  resolve on GitHub Pages; "Open Ops Sandbox" button on the viewer landing page.

### Fixed

- Gate energy check applied the demo battery multiplier twice (regression
  test added).
- `OpsRuntime.reset()` did not clear fault toggles or the takeoff destination.

### Known limitations

Truth-state feedback for the landing lock (no vision model), placeholder
plant/power constants, link/rain faults as toggles, LLM proxy deferred
(rule parser ships key-free), all FlytBase-derived constants unverified
`DESIGN-CHOICE`, no affiliation claimed.

## [1.2.1] — 2026-12-11

Patch over the v1.2.0 evidence: review fixes (correctness, metrics, viewer,
tooling, docs, performance). No protocol rule or frozen artifact changed.
See `docs/release-notes-v1.2.1.md`.

## [1.2.0] — 2026-12-01

**Honest-negative release:** the M4 gate failed, TDOB was evaluated and not
adopted, M5 (rotational INDI) skipped, seeds 2001–2020 remain unused.

### Added

- Dryden turbulence (opt-in, default off): MIL-F-8785C single-point spectra at
  5 m, 100 Hz update with zero-order hold, own appended PRNG stream.
- Translational disturbance observer (opt-in, default off): estimates lumped
  world-frame acceleration disturbance from specific force and commanded thrust.
- Paired rejection harness and the pre-registered v1.2 protocol
  (`docs/v1.2-protocol.md`).

See `docs/v1.2-results.md` for the full failure tables.

## [1.1.0] — 2026-11-30

Foundation: a faster hash-identical core, opt-in raw sensing and estimation,
and observability tooling. Every new layer is opt-in and off by default.

### Added

- Raw sensors (IMU, barometer, GPS, magnetometer) with independent PRNG streams.
- Complementary filter and 15-state error-state EKF behind one pure interface.
- Viewer: shareable versioned URLs, 50 Hz spectrum panel, sensing selectors,
  Gamepad/RC input with neutral-on-disconnect.
- Calibration dataset schema, CSV templates, dependency-free validator.
- Docs: `estimation.md`, `estimation-protocol.md`, `viewer.md`, `perf.md`.

### Changed

- Hot loop: validation memo, precomputed rigid-body constants, cached mixer
  geometry, fewer per-step allocations (+61% single-thread throughput,
  hash-identical output).

## [1.0.0] — 2026-11-28

First release: M1–M7 — 6-DOF rigid body, quad/hex/octo model, cascaded
controller, 3D viewer, seeded disturbances, CMA-ES autotuner, and a one-shot
held-out benchmark (seeds 1001–1020; tuned/default RMS ratio 0.2017
[0.1959, 0.2092] over four gust scenarios).

[Unreleased]: https://github.com/axnast/windbench/compare/v1.5.0...main
[1.5.0]: https://github.com/axnast/windbench/releases/tag/v1.5.0
[1.2.1]: https://github.com/axnast/windbench/releases/tag/v1.2.1
[1.2.0]: https://github.com/axnast/windbench/releases/tag/v1.2.0
[1.1.0]: https://github.com/axnast/windbench/releases/tag/v1.1.0
[1.0.0]: https://github.com/axnast/windbench/releases/tag/v1.0.0
