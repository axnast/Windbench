# Windbench

Windbench: a deterministic test bench for multirotor flight control in wind: simulate, disturb, tune, verify.

[![CI](https://github.com/axnast/windbench/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/axnast/windbench/actions/workflows/tests.yml)

*Why the name:* it is a bench for testing flight controllers against wind.
Formerly **multirotor-sim**.

**▶ [Live 3D Viewer](https://axnast.github.io/Windbench/) · [Live Ops Sandbox](https://axnast.github.io/Windbench/ops.html)**

![Windbench Ops: alarm dispatch routing around the Substation NFZ, an unsafe voice command blocked by the gate (both codes shown), and the storm preset's HIGH_WIND RTH](docs/demo.gif)

| Highlights |
|---|
| **Deterministic 6-DOF core** — pure TypeScript rigid-body + multirotor dynamics, seeded wind/battery/sensor disturbances, bit-identical replays |
| **Ops safety sandbox** — NFZ-aware routing, 8-event failsafe FSM, and a voice/text agent behind one safety gate (34 adversarial gate cases) |
| **Honest held-out evidence** — pre-registered one-shot protocols; storm study with 0 NFZ/geofence breaches and bit-identical audit replay |

## Goals

- Simulate rigid-body multirotor dynamics (6-DOF, motor lag, drag, wind).
- Fly it with a cascaded controller (position → velocity → attitude → rate).
- Automatically find good PID gains by optimising a step-response cost.
- Visualise flights in a 3D browser viewer.

## Roadmap

- [x] **M1 — Rigid-body physics:** 6-DOF state, Newton–Euler dynamics with the
      gyroscopic term, RK4/Euler integrators, conservation test suite
- [x] **M2 — Multirotor model:** motor thrust/torque from RPM², quad/hex/octo
      layouts, mixer matrix, motor lag, drag, ground contact
- [x] **M3 — Cascaded PID controller:** rate → angle → position loops,
      filtered derivative, anti-windup, waypoints
- [x] **M4 — 3D viewer:** Three.js scene, trail, live plots, gain sliders
- [x] **M5 — Disturbances:** wind gusts, sensor noise, battery sag, payload shift
- [x] **M6 — Autotuner:** step-response scoring, CMA-ES optimisation,
      Ziegler–Nichols baselines, one-shot held-out before/after comparison
- [x] **M7 — Documentation and usability:** architecture map, frozen evidence,
      reproduction guide, airframe JSON with simulate/tune CLI; **no second
      tuning attempt** was run
- [x] **Polish:** `docs/demo.gif` added (Ops demo capture)
- [x] **v1.1 — Foundation:** hash-identical hot-loop speed-up, raw sensors +
      complementary/ES-EKF estimation, shareable URLs, frequency plots, Gamepad
      input, calibration dataset schema
- [x] **v1.2 — Wind & rejection:** Dryden turbulence + disturbance observer /
      INDI, both opt-in and default off, evaluated under a fresh pre-registered
      protocol on dev seeds only; held-out 2001–2020 remain unused. Aerodynamic effects (flapping,
      inflow/vortex ring, ground effect) are **deferred** until real calibration
      data exists, or shipped only as clearly labelled placeholder-only opt-in
      layers. **Outcome: Dryden turbulence shipped; TDOB evaluated and not adopted after
the M4 gate failed on dev seeds; M5 skipped.**
- [x] **v1.5 — Ops (merged to `main` via PR #1; released as v1.5.0):** a
      dock-operations layer over the unchanged core — airspace zones,
      NFZ-aware routing, a priority failsafe state machine, and a voice/text
      agent behind one deterministic safety gate — evaluated in a
      pre-registered storm study with a **null primary result** (0/20 vs 0/20
      dock landings at the calibrated 9 m/s gust). Protocol:
      [docs/v1.5-ops-protocol.md](docs/v1.5-ops-protocol.md), results:
      [docs/v1.5-storm-results.md](docs/v1.5-storm-results.md). Built from
      public documentation only; no FlytBase code, APIs, or affiliation is
      claimed, and every FlytBase-derived constant stays labelled unverified
      until checked against the docs.

## Install (development)

Requires Node 22.12 or newer (Vite 8); CI runs 22, 24 and 26.

```bash
git clone https://github.com/axnast/windbench.git
cd windbench
npm install
```

## How to run tests

```bash
npm test            # fast Vitest suite (single run)
npm run test:slow   # seeded 120 s statistics (9 files)
npm run test:watch  # watch mode during development
npm run typecheck   # strict TypeScript check
npm run demo        # 10 s tumbling-box CSV trace -> out/drop-box.csv
npm run demo:hover  # 3 x 10 s hover, takeoff and roll-pulse trace -> out/hover.csv
npm run demo:flight # hex takeoff, square waypoints and hold -> out/flight.csv
npm run demo:disturbance # 3 controllers x 7 rows x 5 seeds -> out/disturbance.csv
npm run dev        # browser viewer at http://localhost:5173/
npm run build      # static viewer site in dist/
npm run preview    # serve the built site locally
```

`npm run demo:hover` writes a 1 kHz, 41-column CSV (30 003 rows) with
commanded and achieved wrenches, ground impulses and energies; the model and
sign conventions are documented in [docs/multirotor.md](docs/multirotor.md).
`npm run demo:flight` writes a 1 kHz, 35-column CSV of setpoint and actual
flight states under the cascaded controller; see [docs/control.md](docs/control.md).
`npm run demo:disturbance` writes the five-seed baseline table below (seven
rows × three controller variants × two windows); see
[docs/disturbances.md](docs/disturbances.md). It takes about 7 minutes.

CI runs `npm ci`, `npm run typecheck`, and the fast `npm test` on Node 22, 24,
and 26, plus `npm run build` on Node 22. `npm run test:slow` runs in a separate
Node 22 job (25-minute timeout) on pushes to `main` and manual dispatch only;
the fast matrix remains the main signal. A separate workflow builds with Vite's
configurable `VITE_BASE` and publishes the viewer to GitHub Pages on every push
to `main` (including a static `404.html` fallback). Dependabot keeps the npm
and Actions dependencies current weekly.

## 3D viewer

[Live demo](https://axnast.github.io/Windbench/) · [viewer notes](docs/viewer.md)


The viewer runs the same core simulator and cascaded controller at a fixed
1 kHz. It shows the hex airframe built from its config, spin-direction-coloured
rotors, body axes with a permanent +x nose marker, a trail, an amber setpoint
marker, orbit/follow camera, live plots and a HUD.

```bash
npm run dev      # http://localhost:5173/
npm run build    # dist/ (set VITE_BASE for GitHub Pages)
npm run preview  # serve dist/ locally
```

Use the mission buttons (Hover, 5 m step, Square, Takeoff), click the ground to
set a waypoint, adjust the altitude/yaw sliders, change gain sliders live, or
pick a speed from 0.25× to 4×. `Space` pauses, `S` steps one millisecond,
`R` resets the flight, `F` toggles follow camera and `A` toggles the body axes.
Gain changes are bumpless: stored integrals are rescaled so `ki·integral` is
preserved. The **Preset** selector loads M3 default, ZN ultimate-gain, ZN
reaction-curve PI (rate only) or the committed autotuned gains straight from
`data/*.json`; moving any slider switches the selector to *Custom*. The two ZN
variants that hard-fail are not offered. See [docs/viewer.md](docs/viewer.md)
for the runner, coordinate mapping and deployment details.

## Windbench Ops (v1.5)

A dock-operations layer over the unchanged core: airspace zones with
NFZ-aware return routing, a priority failsafe state machine, precision
landing with safe-point fallback, and a voice/text agent — every command
passing through **one deterministic safety gate**. Ops code lives in
`src/ops/` (pure, DOM-free) and `src/viewer/ops/` (browser only);
`src/core/` is not edited. Ops is built from public documentation only: it
contains no FlytBase code or APIs and claims no affiliation; every
FlytBase-derived constant remains labelled unverified `DESIGN-CHOICE`
until checked against the docs ([protocol §10](docs/v1.5-ops-protocol.md)).

Per-preset GIFs (rendered from deterministic sim traces, time-compressed):

| Alarm dispatch | Unsafe voice blocked |
|---|---|
| ![Alarm dispatch: route around the Substation NFZ to hover at (85, 60)](docs/gifs/alarm-dispatch.gif) | ![Unsafe voice command blocked by the gate](docs/gifs/unsafe-voice.gif) |

| Storm — stock gains | Storm — tuned gains |
|---|---|
| ![Storm preset with stock gains: HIGH_WIND RTH, precision-landing timeout, RTSL to safe point](docs/gifs/storm-stock.gif) | ![Same storm with tuned gains: same RTSL fallback outcome](docs/gifs/storm-tuned.gif) |

### Headline result (pre-registered, held-out)

At the calibrated gust of 9 m/s on held-out seeds 3001–3020 (run once,
under lock):

| Profile | Dock landings | Wilson 95% CI |
|---|---:|---|
| default | 0/20 | [0.000, 0.161] |
| tuned | 0/20 | [0.000, 0.161] |

Exact McNemar **p = 1.0** (no discordant pairs); neither profile ever
achieved a precision-landing lock. The failsafe chain landed safely at the
safe point in 28/40 runs; 2 crashes (touchdown tilt, one per profile);
**zero NFZ entries and zero geofence breaches**. Full tables, secondaries
and limitations: [docs/v1.5-storm-results.md](docs/v1.5-storm-results.md) ·
frozen protocol: [docs/v1.5-ops-protocol.md](docs/v1.5-ops-protocol.md) ·
postmortem (why the result is null): [docs/v1.5-postmortem.md](docs/v1.5-postmortem.md).

With the two protocol defects fixed, a fresh pre-registered study on held-out
seeds 4001–4020 (run once, under lock) found `default` 0/20 and `tuned` 5/20
dock landings — all five discordant pairs favouring `tuned`, exact McNemar
**p = 0.0625**, which is **null** under its pre-registered p < 0.05 rule.
Zero NFZ entries, zero geofence breaches, replay bit-identical. See
[docs/v1.5.1-storm-results.md](docs/v1.5.1-storm-results.md) ·
protocol: [docs/v1.5.1-ops-protocol.md](docs/v1.5.1-ops-protocol.md).

A larger-sample repeat on fresh held-out seeds 5001–5100 (100 seeds × 2
profiles, run once, under lock) resolved that power limit: `default` 0/100,
`tuned` 15/100 dock landings, 15 discordant pairs all favouring `tuned`,
exact McNemar **p = 0.000061 → supported** under the same pre-registered rule.
See [docs/v1.5.2-storm-results.md](docs/v1.5.2-storm-results.md) ·
protocol: [docs/v1.5.2-ops-protocol.md](docs/v1.5.2-ops-protocol.md).

### Architecture

```mermaid
flowchart LR
  UI["UI buttons"] --> GATE["SafetyGate<br/>single chokepoint"]
  VOICE["Voice / text<br/>intent parser"] --> GATE
  ALARM["Alarm payloads"] --> GATE
  PRESET["Presets"] --> GATE
  GATE --> RT["OpsRuntime tick<br/>zones · failsafe FSM · dock"]
  FSM["Failsafe FSM"] --> RT
  RT --> ADAPT["CoreAdapter<br/>(guidance / wind / battery shims)"]
  ADAPT --> CORE["src/core simulateStep<br/>(unchanged)"]
  RT --> AUDIT["Hash-chained audit log<br/>+ replay"]
```

### Run it

```bash
npm run dev          # viewer at / and Ops at /ops.html (or /ops/, /ops)
npm run ops:smoke    # headless storm run (seed, gust, profile args)
npm run storm:calibrate  # dev-seed sweep that decides G* (protocol §8.1)
npm run storm:study      # held-out run — ONE-SHOT, lock-guarded (§8.2)
npm run storm:calibrate:v151  # v1.5.1 calibration (dev seeds 1–5)
npm run storm:study:v151      # v1.5.1 held-out run — ONE-SHOT (seeds 4001–4020)
npm run storm:study:v152      # v1.5.2 held-out run — ONE-SHOT (seeds 5001–5100)
```

### Determinism and replay

Ops adds no `Math.random` or wall-clock reads: time is sim time, randomness
is the seeded core PRNG. Every approved command is logged with its sim
time; the sampled state hash (FNV-1a over quantized state every 10th step,
plus the event stream) must reproduce exactly on replay — verified in the
slow audit suite and inside the held-out study run itself. Bit-exactness
is claimed only on the same JS engine.

### Limitations

- Precision-landing "lock" is loiter accuracy against truth state — there
  is no camera/fiducial model, sensor noise is off in the study loop.
- Plant and power constants are placeholders (as in v1.0–v1.2); battery
  demo scaling (`ACCEL Nx`) is always labelled in the HUD.
- Link/rain faults are ops toggles, not modelled radios.
- The agent ships the zero-key rule parser + voice; the LLM proxy is
  deferred (see protocol §5.3) — no API key is needed.
- All FlytBase-derived thresholds are unverified design choices
  (protocol §10) pending checks against public docs.

## Architecture

Module map, one-step data-flow diagram, purity/determinism boundary, pinned
invariants, testing strategy and extension points:
[docs/architecture.md](docs/architecture.md).

## Tune your own drone

Describe a 4/6/8-rotor airframe in JSON, check a 5 m step and then run its own
CMA-ES job:

```bash
npm run simulate -- --config examples/quad.json
npm run tune -- --config examples/quad.json --out out/quad-gains.json
```

Schema, examples and caveats: [docs/airframes.md](docs/airframes.md). Committed
tuned gains and the held-out protocol apply to the default hex only.

## Baseline results

True-position RMS (m): mean [min, max] over **five development seeds 1–5**,
120 s runs, sensors off. Windows are **20–60 s** (transient) and **90–120 s**
(steady). Generated by `npm run demo:disturbance` into `out/disturbance.csv`.

| Row | Window | M3 gate | default | gate off |
|---|---|---|---|---|
| calm | 20–60 s | 0.000 | 0.000 | 0.000 |
| calm | 90–120 s | 0.000 | 0.000 | 0.000 |
| light | 20–60 s | 0.919 [0.786, 0.996] | 0.863 [0.651, 0.996] | 0.609 [0.444, 0.762] |
| light | 90–120 s | 0.418 [0.313, 0.553] | 0.369 [0.299, 0.493] | 0.346 [0.251, 0.399] |
| moderate | 20–60 s | 2.956 [2.295, 3.421] | 2.957 [2.298, 3.421] | 2.122 [1.410, 2.811] |
| moderate | 90–120 s | 1.531 [1.098, 2.160] | 1.529 [1.096, 2.162] | 1.352 [0.949, 1.580] |
| gusty | 20–60 s | 4.043 [2.484, 5.427] | 4.044 [2.486, 5.427] | 3.592 [2.239, 5.272] |
| gusty | 90–120 s | 2.859 [1.917, 4.052] | 2.859 [1.916, 4.055] | 2.763 [1.853, 3.234] |
| strong | 20–60 s | 5.895 [4.310, 7.072] | 5.896 [4.316, 7.072] | 4.347 [2.713, 5.993] |
| strong | 90–120 s | 3.201 [2.147, 4.840] | 3.199 [2.147, 4.840] | 2.857 [1.945, 3.453] |
| constant 5 m/s | 20–60 s | 3.683 (det.) | 0.769 (det.) | 1.445 (det.) |
| constant 5 m/s | 90–120 s | 3.680 (det.) | **0.0059** (det.) | 0.0365 (det.) |
| +20 % mass | 20–60 s | 4.990 (det.) | 0.966 (det.) | 2.733 (det.) |
| +20 % mass | 90–120 s | 4.990 (det.) | **0.0077** (det.) | 0.0787 (det.) |

**M3 gate** = `integralDwell = 0` (pre-fix gate, bit-identical to M3);
**default** = the persistent-error release is active; **gate off** =
`integralSeparation = 1e9`, a plain-integration reference that overshoots a 5 m
step by 12.7 % and is not a viable controller. The constant-wind and +20 %
mass rows have no stochastic component with sensors off, so all five seeds are
identical: their zero spread is by construction, not a confidence interval.

Gust scenarios are a **known weakness and the autotuner's target**. The release
fixes the constant-wind and payload equilibria but is neutral under gusts
(gate and default differ by <0.002 m). Gate off lowers the 20–60 s gust RMS by
11–29 % across all five paired seeds, but is worse on constant wind (1.445 vs
0.769 m at 20–60 s, 0.0365 vs 0.0059 m at 90–120 s); M6 must beat **both**
references. Gusty < strong in 90–120 s is reported but not asserted: one of the
five paired differences is negative. Seeds 1–5 are development seeds; M6 will
pre-register the mean RMS over [20, 120] s per scenario on held-out seeds
1001–1020, compared by paired differences against all three references. See
[docs/disturbances.md](docs/disturbances.md) for the statistics and caveats.

## Results (M6)

**Headline:** geometric mean tuned/default true-position RMS over the four
stochastic gust scenarios (light, moderate, gusty, strong) on held-out seeds
1001–1020 is **0.2017 [0.1959, 0.2092]** (paired bootstrap 95% CI, 10,000
resamples) — about **5× lower RMS** than M5 default. Every paired CI excludes
zero and 100% of seeds improved. Run on 2026-11-28 from commit `3a2bf0e` with
`data/tunedGains.json` SHA-256
`3fff4a67fb4070b755f9d435de476a440035c331711951b76f3fea685c6a9ea1`.
Full tables: [docs/tuning.md](docs/tuning.md) and
[the verbatim console record](docs/results/benchmark-heldout-console.txt).

### Headline vs each baseline

| baseline | tuned/default RMS | 95% CI |
|---|---:|---:|
| M3 gate | 0.2008 | [0.1950, 0.2079] |
| M5 default | 0.2017 | [0.1959, 0.2092] |
| gate off (reference) | 0.2580 | [0.2481, 0.2697] |
| ZN ultimate-gain | 0.2039 | [0.1981, 0.2115] |
| ZN reaction-curve PID | fails (no valid RMS) | excluded |
| ZN reaction-curve PI | fails (no valid RMS) | excluded |
| ZN reaction-curve PI (rate only) | 0.2019 | [0.1957, 0.2098] |

### Secondary: all six scenarios

| baseline | tuned/default RMS | 95% CI |
|---|---:|---:|
| M3 gate | 0.0729 | [0.0713, 0.0748] |
| M5 default | 0.0868 | [0.0850, 0.0892] |
| gate off (reference) | 0.1128 | [0.1096, 0.1166] |
| ZN ultimate-gain | 0.0820 | [0.0802, 0.0842] |
| ZN reaction-curve PI (rate only) | 0.0864 | [0.0845, 0.0889] |

The two ZN reaction-curve variants hard-fail and are excluded. constant5 and
mass20 are reported separately (M5 default): tuned/default RMS **0.0057**
[0.0055, 0.0060] and **0.0452** [0.0446, 0.0457], with 100% of seeds improved;
they are deterministic apart from sensor noise and dominated by integrator trim
speed, so the much smaller all-six mean is not the headline.

### Costs and caveats

- Both windows are reported: tuned/default RMS is 0.126–0.226 in [20,60] s
  (4.4–7.9× better) but 0.287–0.312 in [90,120] s (≈3.4× better). The integrator
  trims the mean wind sooner; the late window is gust/authority-limited.
- ZN could not tune the position loop (no finite ultimate gain for a P-only loop
  on a double integrator), so its position gains stay at defaults; its wind
  results match the default and it is not a stronger gust baseline.
- Tuned gusty and strong RMS are nearly equal (0.921 vs 0.927 m) against the
  default's 3.551 vs 4.650 m: near the 30° tilt / 6 m/s² command limits.
- Costs: jitter 0.172 vs 0.052 rad/s, peak motor rate ~3.5× (dev exploratory),
  5 m step overshoot 0.067 vs 0.045 m, peak step tilt 22.6° vs 5.6°. Dev
  exploration found ×2 sensor jitter 0.347 rad/s, mismatch step RMS up to 2.8×
  worse (still below default's nominal 0.0190 m in absolute terms), and latency
  up to 100 ms tolerated with larger overshoot. All exploratory numbers use dev
  seeds; held-out seeds are spent.
- Result is bound-limited: position kp is exactly at its upper bound 1.0 and ki
  is 0.198162, within 2% of the 0.2 upper bound.
- The pre-registered "five stochastic scenarios" was ambiguous; the four gust
  scenarios were chosen **after dev ratios were known** as the less favourable
  definition, before the held-out run.
- Held-out seeds use the same wind process and +x mean direction as dev seeds:
  they test different realizations, not other wind types. Plant constants are
  placeholders, actuator latency is zero, there are no ESC/motor current limits
  and no hardware validation. Square settling is omitted (a four-leg path never
  settles); step settling is retained.

### Deviations and reproduction

Full commands, seeds, runtimes, artifact hashes and the determinism caveat are
in [docs/REPRODUCE.md](docs/REPRODUCE.md); frozen evidence is in
[docs/results/](docs/results/).

Pre-run amendments 1–8, deviations a–e, the headline amendment and the
dev-only robustness/ablation grids are documented in
[docs/tuning.md](docs/tuning.md). No candidate was re-selected after the
held-out run.

```bash
npm run tune:baselines    # dev seeds 1-5 baseline costs
npm run tune:robustness   # exploratory dev robustness grid
npm run tune:ablation     # exploratory dev gain attribution
npm run benchmark -- --dev --steps 30000   # pre-flight; dev seeds, no lock
npm run benchmark         # held-out run, ONCE; writes out/benchmark.lock
npm run simulate -- --config examples/quad.json  # airframe smoke mission
npm run tune -- --config examples/quad.json --out out/quad-gains.json
```

A completed held-out run records the gains SHA-256, git commit, seeds and
headline configuration in `out/benchmark.lock` and in the tracked
`docs/results/benchmark-heldout.lock.json`; a further held-out run is refused
without `--allow-rerun` and must be reported as a second attempt. Full
commands, seeds, runtimes and hashes: [docs/REPRODUCE.md](docs/REPRODUCE.md).

## Project layout

```
src/core/math/        pure Vec3, Quat, Mat3 primitives
src/core/             rigid-body dynamics, integrators, energy diagnostics
src/core/multirotor/  config, JSON airframe loader, motors, mixer, dynamics, ground
src/core/control/     PID, attitude, position loops and the cascade
src/core/disturbance/ seeded wind, noise, battery, payload and scenario boundary
src/core/simulation/  the one pure step shared by viewer, demos and benchmarks
src/core/tuning/      protocol, cost, CMA-ES, statistics, benchmark guard
src/ops/              Ops engine: zones, router, failsafe FSM, dock, gate, audit
src/viewer/           Three.js viewer, runner, plots and controls
src/viewer/ops/       Ops page: 3D scene, HUD, voice input
tests/                Vitest unit and physics tests
scripts/              CLI shells: demos, simulate, zn, tune, benchmark, reports
examples/             quad/hex/octo airframe JSON
docs/results/         frozen evidence and the one-shot held-out records
docs/                 architecture, tuning, viewer, reproduction and model notes
index.html            Vite entry point for the viewer
ops.html, ops/         Vite entry points for the Ops page
404.html              static not-found page served by GitHub Pages
vite.config.ts        base path and build configuration
out/                  generated CSV traces (gitignored)
dist/                 built static viewer (gitignored)
```

## Contributing / workflow

- Work on a branch per feature: `git checkout -b feature/<name>`
- Small commits with Conventional Commit messages (`feat(core): rigid body dynamics`)
- Open a pull request into `main`; CI runs typecheck and tests
- Read [CONTRIBUTING.md](CONTRIBUTING.md) and [WORKING_RULES.md](WORKING_RULES.md) first
- Release history: [CHANGELOG.md](CHANGELOG.md) · security: [SECURITY.md](SECURITY.md)


## Version History & Known Limitations

> **Status:** v1.2.1 = Dryden turbulence + translational disturbance observer
> (TDOB), both opt-in and default off. TDOB was evaluated on dev seeds 1–5,
> **failed its pre-registered M4 gate and was not adopted**; M5 (INDI) is
> skipped. No held-out seed was used. v1.2.1 is a patch over the v1.2.0 evidence
> (see [docs/release-notes-v1.2.1.md](docs/release-notes-v1.2.1.md),
> [docs/v1.2-results.md](docs/v1.2-results.md), [ROADMAP.md](ROADMAP.md),
> [STATUS.md](STATUS.md) and [WORKING_RULES.md](WORKING_RULES.md)).

> **v1.5 Ops (merged to `main`, released as v1.5.0):** Phases 1–4 are complete — engine, safety gate + voice/text agent,
> a pre-registered held-out storm study (seeds 3001–3020, run once: **null
> primary result**, neither profile achieved a precision dock landing at the
> calibrated 9 m/s gust), audit/replay, and an animated `/ops` page. See
> [docs/v1.5-storm-results.md](docs/v1.5-storm-results.md).

> **v1.1:** opt-in raw sensors with complementary/ES-EKF estimation, a faster
> hash-identical core loop, shareable URLs, a 50 Hz spectrum panel and Gamepad
> RC input. Sensing stays Off by default; the v1.0 evidence is unchanged. See
> [docs/estimation.md](docs/estimation.md), [docs/viewer.md](docs/viewer.md) and
> [docs/perf.md](docs/perf.md).

> **Estimator limitation:** with the v1.0 tuned gains, estimated-state feedback
> degrades light-wind tracking by 1.79× (complementary) and 1.60× (ES-EKF)
> versus truth feedback, failing the 1.5× rule in that cell (Amendment A; the
> truth baseline is only 0.12 m). All other tuned cells and all default-gain
> cells pass. Thresholds were set after dev-seed results were seen; seeds
> 2001–2020 remain unused.

> **Status:** Milestone 6 (autotuner and held-out benchmark) is complete; the
> M7 polish work (architecture, reproduction evidence, airframe JSON) is done.
> The core is pure, deterministic TypeScript. `npm test` runs the fast suite
> and CI owns `npm run test:slow`. The held-out benchmark is **one-shot**,
> guarded by both `out/benchmark.lock` and the tracked
> `docs/results/benchmark-heldout.lock.json`; see [Results](#results-m6) and
> [docs/tuning.md](docs/tuning.md).

## Limitations and what I would do next

The plant constants are placeholders and no real build has been flown;
hardware calibration against a real airframe is the first priority. Nominal
actuator latency is zero and motor/ESC current limits are absent, so the
reported gains do not capture those effects. Wind is one seeded gust family;
other wind models and ground effect are not validated. A second tuning attempt
with wider position kp/ki bounds and latency in the cost would be reported as
**attempt 2** on a fresh pre-registered seed set (2001–2020), never reusing
1001–1020. No such attempt has been run. See
[docs/tuning.md](docs/tuning.md#limitations-state-these-with-every-claim) and
[docs/architecture.md](docs/architecture.md#honest-limitations).

## References

- Hansen, N. (2001). *Completely Derandomized Self-Adaptation in Evolution
  Strategies*. Evolutionary Computation 9(2), 159–195.
- Hansen, N. (2016). *The CMA Evolution Strategy: A Comparing Review*. In
  Lozano et al. (eds.), *Towards a New Evolutionary Computation*, Springer,
  75–102.

## License

MIT, see [LICENSE](LICENSE).
