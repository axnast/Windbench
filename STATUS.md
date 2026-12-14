# Status

**v1.2 released as the honest-negative outcome: the M4 gate failed.**

| Item | State |
|---|---|
| Latest release | **v1.2.1**, annotated tag at `cf7de7d`, published 2026-12-11. Previous release: v1.2.0, tag `616b8f4`. |
| v1.2 scope | Dryden turbulence + translational disturbance observer (TDOB), both opt-in and default off |
| v1.2.1 scope | Post-v1.2.0 review fixes (correctness, metrics, viewer, tooling, docs, performance); no protocol rule or frozen artifact changed |
| v1.2 outcome | TDOB evaluated on dev seeds 1–5 and **not adopted**; see [docs/v1.2-results.md](docs/v1.2-results.md) |
| v1.2 gate | **FAIL**: A1 11/56 (17 failures), A2 0/24, A3 2/12, A4 22/24; A5 passes, A6 deferred |
| M5 (rotational INDI) | **Skipped** under protocol §6; never evaluated |
| Frozen evidence | All v1.0/v1.1 artifacts re-verified byte-identical; see the hash table in `docs/v1.2-results.md` |
| Fast suite | 64 files, 526 passed / 1 skipped. The last recorded idle wall time was 41.59 s at 491 tests (v1.2 M4); re-measure before claiming the 45 s budget. |
| Slow suite | 6 files, 17 passed; last recorded 91.31 s idle (v1.2 M4) |
| Typecheck / build | Green |
| Browser QA | **Not performed by the agent**; human sign-off outstanding |
| Estimation protocol | `docs/estimation-protocol.md`, frozen with post-results Amendment A |
| v1.5 Ops | **In progress** on branch `feature/v1.5-ops`; Phase 0 (docs) complete 2026-12-14, no code yet; see `docs/v1.5-ops-protocol.md` |
| v1.5 protocol | `docs/v1.5-ops-protocol.md`, skeleton, **not frozen** (freeze before calibration) |
| Seeds 3001–3020 | **Reserved** for the v1.5 Ops held-out storm study; unused |
| Seeds 2001–2020 | **Reserved and unused**; held for one possible attempt 2 |
| Seeds 1001–1020 | Frozen, never rerun |
| v1.2 protocol | `docs/v1.2-protocol.md`, frozen; **no amendment made** |

## v1.2 result in one paragraph

Dryden turbulence is implemented, validated and default off. TDOB is
implemented, default off and measures well (A5 passes 12/12), but the
pre-registered A2 rule is ill-posed — its turbulence-on/off ratio cannot reach
≤ 0.90 for any controller, and a better observer makes the denominator smaller.
That is a protocol error, recorded as such, but the rule was applied as written
and the gate failed. A3 (calm + estimated feedback) and A4 (motor chatter) also
fail independently. No rule, threshold, gain or default was changed to make a
cell pass.

## Attempt 2 (idea only, not started)

Prerequisites in order: (1) a dated protocol amendment written before any new
evaluation, fixing A2's comparison; (2) a chatter limiter / cutoff-selection
rule frozen before the re-run; (3) a calm-wind gate for the A3 regression;
(4) a full dev re-run on 1–5 reported as a second attempt with the original
failure retained; (5) only then, if authorised, seeds 2001–2020 exactly once,
with no tuning on them.

## v1.5 Ops, Phase 0 (2026-12-14)

Maintainer decision dated 2026-12-14: the dock-operations layer is v1.5
(ROADMAP renumbered accordingly; v1.3/v1.4 deferred, PX4 SITL → v1.6).
Phase 0 committed the protocol skeleton (`docs/v1.5-ops-protocol.md`,
unfrozen) and roadmap/status renumbering. No code, no core change, no seed
used. Recorded deviations from the source build plan: the core battery model
is the single SOC source (no invented rotor disk area, no second power
model); Phase 2 ships the rule-based intent parser and voice first, with
the serverless LLM proxy deferred; the storm gust is a ramped mean wind
implemented in the ops adapter. The protocol's §8.1 proposals (profile
naming, crash definition, wind direction) freeze in a later commit before
any calibration run.

## Outstanding

1. Idle-machine wall times and the full frozen hash table are complete; see
   `docs/perf.md` and `docs/v1.2-results.md`. The fast suite met its 45 s
   budget, so no tests were moved to `tests/slow`.
2. Human browser QA against `docs/viewer.md` (outstanding from v1.1).
3. Maintainer decision on tagging v1.2.0 or on attempt 2.

## Known limitations

See `docs/release-notes-v1.2.0.md` (draft) for the full list: placeholder
turbulence and sensor constants, no browser QA, no aerodynamic torque, no motor
electrical model, and the failed rejection gate.
