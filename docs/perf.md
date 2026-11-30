# Performance notes

This file records the v1.1 W1 hot-loop work. Numbers come from the development machine; they are not CI gates.

## Environment

| Item | Value |
|---|---|
| CPU | AMD Ryzen 5 5500U (6 cores / 12 threads) |
| Node | v24.19.0 |
| OS | Windows |
| Date | 2026-11-28 |

## Method

- `npm run bench:hotloop` — deterministic single-thread `simulateStep` workload, 60,000 steps, 5 runs, median reported.
- `npm run bench:throughput` — existing multi-worker probe.
- Each run is preceded by a discarded warm-up. CPU and power state are not controlled; treat differences below ~10% as noise and prefer `bench:hotloop`.

## Single-thread hot loop (median of 5)

| Commit | Optimisation | Median | Steps/s | Change |
|---|---|---:|---:|---:|
| `83aa462` | baseline | 1772.2 ms | 33,857 | — |
| `f777e95` | validation cache | 1656.2 ms | 36,228 | +7% |
| `f4fdfc8` | rigid-body model | 1571.1 ms | 38,191 | +5% |
| `6da6593` | mixer plan | 1120.1 ms | 53,565 | +40% |
| `1bb0e02` | allocation cleanup | 1085.9 ms | 55,252 | +3% |

**Result: +63% over the baseline**, exceeding the ≥20% target.

The validation cache and rigid-body model are small wins; the dominant cost was rebuilding and inverting the 4×4 mixer Gram matrix on every step. Caching the mixer geometry by config identity removed two matrix builds and one inversion per step.

## Multi-worker throughput

Measured at the end of W1 (earlier baseline in the v1.1 plan for comparison):

| Workers | Steps/s |
|---:|---:|
| 1 | 30,849 |
| 2 | 58,615 |
| 4 | 93,262 |
| 6 | 104,402 |
| 8 | 108,269 |
| 12 | 105,612 |

The earlier baseline was 53,661 steps/s warm for one worker and 102,100 for six. Single-worker numbers are noisy on this laptop; the trend at 8–12 workers is a modest improvement. Parallel scaling is not a W1 goal.

## Correctness

All optimisations are gated by two byte-level digests:

- `FROZEN_M3_DIGEST` (`8ed20e2e…`) — pre-M5 all-off flight path.
- `FROZEN_DISTURBED_DIGEST` (`bfdd95ea…`) — moderate wind + legacy sensors + realistic battery + payload, captured at `v1.0.0` before W1.

Both are unchanged after every W1 commit. Additional bit-identity tests cover validation caching, the rigid-body model and the mixer plan across quad/hex/octo, battery-scaled and payload configs.

## Reverted attempts

None.

## v1.2 M2 — Dryden turbulence

Measured with the same `npm run bench:hotloop` command (60,000 steps, five
runs, median), on the same machine. This is the **undisturbed** workload;
compare it only with other undisturbed runs, not with the disturbed W1 table.

| Commit | Config | Median | Steps/s | Note |
|---|---|---:|---:|---|
| `939bad0` | `turbulence` absent | 494.3 ms | 121,385 | M0 byte-identity gate passes |

With turbulence absent or disabled, `windStep` performs one optional-property
read and no PRNG draws or filter updates. The enabled path updates five filter
states at 100 Hz and consumes five Gaussians per update; its cost is measured
in the M3/M4 evaluation reports, not asserted in CI.

Fast suite at the same commit: 59 files, 471 passed, 1 skipped, 39.9 s wall.

## Rules for future changes

- Never re-associate sums, replace `Math.hypot`, or reorder RK4 stages in the name of speed.
- Any arithmetic change must be justified by a new protocol, not a performance PR.
- Do not assert timing in CI.
- Re-run the digests before and after every performance commit.
