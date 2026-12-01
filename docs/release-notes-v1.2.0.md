# Windbench v1.2.0 release notes (draft — not tagged)

**Status: released.** Tag `v1.2.0` was created at commit `616b8f4` and pushed
to `origin` on 2026-12-01. These notes describe the honest-negative release:
the M4 gate failed, TDOB was evaluated and not adopted, M5 was skipped, and
seeds 2001–2020 remain unused.

## What v1.2 is

v1.2 adds two opt-in layers to the unchanged v1.1 core:

- **Dryden turbulence** — a single-point (uniform) wind field using the
  MIL-F-8785C spectra at 5 m altitude, 100 Hz update with zero-order hold, and
  its own appended PRNG stream. It is **off by default** in the core, the
  viewer and every CLI/demo path. No new dependency.
- **Translational disturbance observer (TDOB)** — estimates lumped world-frame
  acceleration disturbance from measured specific force and the commanded
  thrust, then feeds `−d̂` into the position-loop acceleration command. It is
  **off by default** and inert unless `SimulationPlant.observer` is supplied.

Everything else is unchanged: M6 cost, tuner dimensions, tuned gains,
estimator defaults, benchmark scenario lists and all v1.0/v1.1 evidence.

## What was evaluated, and what happened

A pre-registered protocol (`docs/v1.2-protocol.md`, frozen before any v1.2
result) tested `off` and `dob` across four turbulence scenarios, four feedback
modes and two gain sets on development seeds 1–5, with paired turbulence-on/off
runs. Full detail is in `docs/v1.2-results.md`.

| Rule | Result |
|---|---|
| A1 — zero failures | **FAIL — 11/56 cells, 17 failures** |
| A2 — rejection ratio ≤ 0.90 | **FAIL — 0/24 cells** |
| A3 — calm/light non-regression ≤ 1.05 | **FAIL — 2/12 cells** |
| A4 — actuator activity ≤ 1.25× | **FAIL — 2/24 cells** |
| A5 — disturbance estimate error | PASS — 12/12 |
| A6 — INDI | DEFERRED |

**The M4 gate failed, so TDOB is evaluated but not adopted and M5 (rotational
INDI) is skipped.** A1 initially appeared to pass because the dev report
printed only the final seed's failure count; after summing over seeds, 11 cells
with 17 failures were found and are reported as failures. The A2 rule as
pre-registered is ill-posed: the
turbulence-on/off ratio cannot reach ≤ 0.90 for any controller because
turbulence only adds error, and a better observer shrinks the denominator
(with truth feedback, the paired off-run drops from 3.94 m to 0.0195 m in
turb-moderate). That was **our protocol error, not an observer result**. The
rule was applied exactly as written; no amendment, threshold change or gain
change was made to make a cell pass.

The failures are reported as failures. An appendix in `docs/v1.2-results.md`
records post-hoc, exploratory comparisons (same-wind observer-on/off, per-seed
ratios including seed 4 where the observer hurt, and a one-seed cutoff
diagnostic). Those were **not used for the gate**; fixing A2 alone would not
have changed it, because A3 and A4 fail independently.

## Seeds

- 1–5: development and all threshold-setting; used.
- 1001–1020: v1.0 one-shot held-out; frozen, never rerun.
- **2001–2020: reserved and unused.** No held-out seed was run for v1.2.

A possible "attempt 2" is only an idea. Its prerequisites are a dated protocol
amendment fixing A2, a chatter limiter / cutoff-selection rule frozen before
the re-run, a calm-wind gate, a full dev re-run on 1–5, and only then — if
authorised — seeds 2001–2020 exactly once.

## Limitations

- **No browser QA was performed by the agent**; human sign-off remains outstanding.
- Turbulence scales, sensor sigmas and battery values are **literature-backed
  placeholders**, not measured specifications. No hardware data.
- No aerodynamic torque sources (flapping, inflow/vortex-ring, ground effect),
  motor electrical model, propeller curves or battery upgrade.
- Turbulence is a single-point uniform field: no spatial gradient and no
  rotor-to-rotor differences.
- TDOB with legacy sensor noise is unavailable (that path has no
  accelerometer), reported as such rather than as a failure.
- `truth` feedback is a simulator oracle, not a deployable sensor.
- The dev failure column now sums failures over all seeds and both paired arms;
  this is a reporting fix only.

## Verification

Frozen v1.0/v1.1 artifacts and the two M3-era digests are re-verified
byte-identical at the final commit; see the hash table in
`docs/v1.2-results.md`. On an idle machine the fast suite took **41.59 s**
(63 files, 491 passed / 1 skipped) and the slow suite **91.31 s** (6 files,
17 passed), both inside the protocol budgets; see `docs/perf.md`. The earlier
81.5 s fast-suite figure was measured under concurrent load and is invalid.

Tagging and pushing v1.2.0 were explicitly authorised by the maintainer.
