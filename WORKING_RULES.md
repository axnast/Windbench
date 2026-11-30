# Working rules

These rules bind every change after v1.1.0.

## Evidence

1. The v1.0.0 frozen artifacts are immutable: M3 digest, held-out CSV, tuned
   gains file, dev-suite cost values and captured result files.
2. Never rerun held-out seeds 1001–1020. Seeds 2001–2020 are reserved for a
   future pre-registered protocol and are unused until then.
3. Any new benchmark or estimator protocol is written **before** evaluation.
   If a threshold is set after seeing results, it is recorded as a dated
   amendment that says so.

## Code

4. `src/core` stays pure, deterministic and DOM-free; no new runtime
   dependencies; strict TypeScript under both tsconfigs.
5. Every model and control change is opt-in and off by default.
6. Bit-identity changes require digest tests; arithmetic is never reassociated
   for speed without a new protocol.
7. Commits are small and Conventional; each keeps typecheck and the fast suite
   green.

## Reporting

8. Report failures as failures; never change a rule to make a cell pass.
9. Distinguish dev-seed diagnostics from pre-registered benchmarks.
10. State limitations explicitly — especially missing hardware data and
    missing browser QA.
