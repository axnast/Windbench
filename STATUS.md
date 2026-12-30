# Status

**v1.5.0 (Ops) is the latest release.** The v1.2 evidence remains the honest-negative
outcome: the M4 gate failed and TDOB was not adopted.

| Item | State |
|---|---|
| Latest release | **v1.5.0**, annotated tag on the Ops merge + fixes (2026-12-14). Previous release: v1.2.1, tag `cf7de7d`. |
| v1.2 scope | Dryden turbulence + translational disturbance observer (TDOB), both opt-in and default off |
| v1.2.1 scope | Post-v1.2.0 review fixes (correctness, metrics, viewer, tooling, docs, performance); no protocol rule or frozen artifact changed |
| v1.2 outcome | TDOB evaluated on dev seeds 1–5 and **not adopted**; see [docs/v1.2-results.md](docs/v1.2-results.md) |
| v1.2 gate | **FAIL**: A1 11/56 (17 failures), A2 0/24, A3 2/12, A4 22/24; A5 passes, A6 deferred |
| M5 (rotational INDI) | **Skipped** under protocol §6; never evaluated |
| Frozen evidence | All v1.0/v1.1 artifacts re-verified byte-identical; see the hash table in `docs/v1.2-results.md` |
| Fast suite | 80 files, 685 passed / 1 skipped (2026-12-30, 136 s under load). Historical v1.2 M4 idle record: 41.59 s at 491 tests. |
| Slow suite | 9 files, 21 passed (2026-12-14, 188 s under load; includes the 3 ops audit/determinism/preset suites) |
| Typecheck / build | Green |
| Browser QA | **Not performed by the agent**; human sign-off outstanding |
| Estimation protocol | `docs/estimation-protocol.md`, frozen with post-results Amendment A |
| v1.5 Ops | **Released as v1.5.0** — Phases 1–4 complete, merged to `main` via PR #1 and live on Pages; voice-in-Chrome human sign-off and outreach send outstanding (maintainer) |
| v1.5 protocol | `docs/v1.5-ops-protocol.md`, **frozen 2026-12-14** before calibration (one dated amendment: mission budget 180 s) |
| v1.5 postmortem | `docs/v1.5-postmortem.md` (2026-12-30): the null primary result is explained by two protocol defects — a 6° lock-tilt cap below the ~14.7° steady tilt at 9 m/s, and RTH/RTSL climbing to the 40 m task altitude. Frozen result unchanged; 3001–3020 not re-run. |
| v1.5 ops revisions | `docs/v1.5-ops-revisions.md` (2026-12-30): F1 fixed (gate derived from the plant envelope; admits the wind's tilt 100 % of in-band search time) and F2 fixed (RTH/RTSL at current altitude). Still 1/11 dev-seed dockings under the default profile: the remaining limit is horizontal accuracy under turbulence, not thresholds. Not pre-registered, not a result. |
| v1.5.1 protocol | `docs/v1.5.1-ops-protocol.md`, **frozen 2026-12-30** before any held-out run; fresh seed block 4001–4020 |
| v1.5.1 results | `docs/v1.5.1-storm-results.md`: G\* = 9 m/s (re-derived on dev seeds 1–5); default 0/20, tuned 5/20 dock landings; 5 discordant pairs all favouring tuned; exact McNemar p = 0.0625 → **null** by the pre-registered rule (p < 0.05). Seeds 4001–4020 now spent. |
| v1.5.2 protocol | `docs/v1.5.2-ops-protocol.md`, **frozen 2026-12-30** before any held-out run; fresh seed block 5001–5100, n = 100 |
| v1.5.2 results | `docs/v1.5.2-storm-results.md`: default 0/100, tuned 15/100 dock landings; 15 discordant pairs all favouring tuned; exact McNemar p = 0.000061 → **supported**. Seeds 5001–5100 now spent. |
| Seeds 3001–3020 | **Spent** — the v1.5 Ops held-out storm study ran once under lock (null primary result, 0/20 vs 0/20); never rerun |
| Seeds 4001–4020 | **Spent** — the v1.5.1 Ops held-out storm study ran once under lock (null primary result, 0/20 vs 5/20); never rerun |
| Seeds 5001–5100 | **Spent** — the v1.5.2 Ops held-out storm study ran once under lock (supported: 0/100 vs 15/100); never rerun |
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

## v1.5 Ops, Phase 1 (2026-12-14)

Engine landed in `src/ops/` (pure, DOM-free; `src/core/` untouched — empty
diff): types + default site, geo-projection, geometry, NFZ router, core
adapter over `simulateStep` (guidance/battery/wind-override shims in ops),
failsafe FSM, dock controller, deterministic `OpsRuntime` tick with runtime
zone enforcement. Phase 1 exit criteria met: engine unit tests and the slow
determinism test green (same seed → identical storm hash, different seed →
diverges), and the headless storm smoke (`npm run ops:smoke`) completes the
full HIGH_WIND → RTH → precision-landing-timeout → RTSL → safe-point story
at a placeholder gust of 13.5 m/s for the default profile. Tuned at the
same placeholder gust also times out on seed 1 — whether preset 4's clean
dock landing occurs is for the Phase 3 calibration to decide, not assumed.
Pre-freeze amendment recorded in the protocol §4.7/Amendments (arrival
radius 3.0 m; search clock altitude-gated). Fast suite: 74 files,
599 passed / 1 skipped (76 s, machine under load; one pre-existing OU-wind
statistic test timed out under contention in a first run and passed alone
in 6.9 s and in the rerun).

## v1.5 Ops, Phase 2 (2026-12-14)

Safety gate landed as the single chokepoint (`SafetyGate`, wired into
`OpsRuntime.submitCommand`): schema → state/dock placement → active
failsafe → altitude/distance → target zone → route → energy, collecting all
violations. Alarm parser (validate → ENU → gate, metadata sanitized),
6-tool schema with batch cap of 3, rule-based intent parser with site
registry, and the four presets through the real gate. Phase 2 exit criteria:
presets 1–2 fast-tested (alarm dispatch approved with NFZ clearance, unsafe
voice blocked with both codes and zero motion); presets 3–4 slow-tested
(both complete terminal landings at placeholder gust 13.5 m/s, no NFZ
entry — landing story still awaits Phase 3 calibration); 34-case adversarial
gate table + seeded property test (blocked ⇒ no motion) pass. `/ops` page
ships in the build (voice push-to-talk, text fallback, preset buttons,
gate log); voice in Chrome still needs human sign-off. Fast suite:
78 files, 655 passed / 1 skipped. LLM proxy remains deferred by decision.

## v1.5 Ops, Phase 3 (2026-12-14)

Protocol frozen before calibration (one dated post-freeze amendment:
mission budget 120 s → 180 s, dev smoke seen, no calibration/held-out
results seen). Calibration on dev seeds 1–5: **G\* = 9 m/s** (both profiles
survive all seeds only there; touchdown tilt binding). Held-out study on
seeds 3001–3020 ran once under lock (`docs/results/storm-heldout.lock.json`):
**null primary result — dock landings 0/20 vs 0/20, McNemar p = 1**; neither
profile ever locked; 2 crashes (one per profile); NFZ entries and geofence
breaches zero; seed-3001 audit replayed bit-identical. Full results:
`docs/v1.5-storm-results.md`. Audit log + replay landed (hash-chained,
FNV-1a; replay verified in slow suite). `/ops` is now an animated 3D page
(scene, HUD, fault toggles, gate log, audit export/verify); demo GIF at
`docs/demo.gif` recorded from the real page. A gate energy bug found via
the page (demo multiplier applied twice) is fixed with a regression test.
Fast suite: 79 files, 662 passed / 1 skipped.

## v1.5 Ops, Phase 4 (2026-12-14)

Outreach docs complete: README Ops section (pitch, demo GIF, headline
null-result table with intervals, Mermaid architecture, how-to-run,
determinism/replay, limitations, protocol/results links), GIFs recorded,
outreach message drafted (kept maintainer-local, not tracked). Merged to
`main` via PR #1 and live on Pages (capital `/Windbench/` — lowercase 404s;
links fixed in `6af2f7d`). Post-merge fixes: shape/standoff aliases,
dock-reset, gate demo-multiplier, mic-permission request, in-scene labels,
dark theme, generated preset GIFs. Not done by the agent: sending the
message, human voice-in-Chrome sign-off. v1.5.0 was tagged and released
after this phase (`ac89ae2`), so v1.5.0 — not v1.2.1 — is the latest release.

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
