# Status

**v1.2 M4 evaluation closed: the gate failed. No release tag yet.**

| Item | State |
|---|---|
| Latest release | v1.1.0, tag `ed24b72` (pushed by the maintainer). No v1.2 tag until explicitly authorised. |
| v1.2 scope | Dryden turbulence + translational disturbance observer (TDOB), both opt-in and default off |
| v1.2 outcome | TDOB evaluated on dev seeds 1–5 and **not adopted**; see [docs/v1.2-results.md](docs/v1.2-results.md) |
| v1.2 gate | **FAIL**: A1 11/56 (17 failures), A2 0/24, A3 2/12, A4 22/24; A5 passes, A6 deferred |
| M5 (rotational INDI) | **Skipped** under protocol §6; never evaluated |
| Frozen evidence | All v1.0/v1.1 artifacts re-verified byte-identical; see the hash table in `docs/v1.2-results.md` |
| Fast suite | Green; idle-machine wall time to be re-measured (the 81.5 s under 11 concurrent processes is invalid) |
| Slow suite | Green; idle-machine wall time to be re-measured |
| Typecheck / build | Green |
| Browser QA | **Not performed by the agent**; human sign-off outstanding |
| Estimation protocol | `docs/estimation-protocol.md`, frozen with post-results Amendment A |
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

## Outstanding

1. Idle-machine re-measurement of `npm test` and `npm run test:slow`; if the
   fast suite exceeds its 45 s budget, move heavy tests to `tests/slow`.
2. Final byte-identity verification of all frozen v1.0/v1.1 artifacts.
3. Human browser QA against `docs/viewer.md` (outstanding from v1.1).
4. Maintainer decision on tagging v1.2.0 or on attempt 2.

## Known limitations

See `docs/release-notes-v1.2.0.md` (draft) for the full list: placeholder
turbulence and sensor constants, no browser QA, no aerodynamic torque, no motor
electrical model, and the failed rejection gate.
