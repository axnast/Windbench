# Reproduction guide

Every published number in this repository can be regenerated from source with
the commands below. The frozen evidence in [`results/`](results/) is a
byte-identical copy of the generated files from the recorded runs; do not
regenerate those copies in place. `out/` is gitignored.

## Environment and determinism

```bash
npm ci                    # Node >= 20.19
npm run typecheck
npm test                  # fast suite only; npm run test:slow is CI-owned
```

All randomness comes from seeded xoshiro128**/splitmix32 streams; worker
results are merged in seed order. Outputs are **bit-identical only on the same
JS engine** (same Node version and CPU float behaviour). A different Node
major/minor can change `Math` results and float formatting, so compare hashes
on the same engine before treating a mismatch as a model change. The exact
Node version of the original runs was not recorded.

## Commands, seeds and runtimes

Runtimes are for the 6-core/12-thread reference laptop. **Measured** means
recorded in the project docs; **derived** means estimated from the measured
8-worker throughput (12.4 s per 5 × 120 s evaluation ≈ 48 s of simulated time
per wall second).

| Table / artifact | Command | Seeds | Runtime |
|---|---|---|---|
| Drop-box demo → `out/drop-box.csv` | `npm run demo` | none | seconds (derived) |
| Hover demo → `out/hover.csv` | `npm run demo:hover` | none | seconds (derived) |
| Flight demo → `out/flight.csv` | `npm run demo:flight` | none | ~1 min (derived) |
| Disturbance demo → `out/disturbance.csv` | `npm run demo:disturbance` | 1–5 | ~7 min (derived: the measured ~13 min run flew each trajectory once per window; both windows now share one flight) |
| Quick disturbance → `out/disturbance-quick.csv` | `npm run demo:disturbance -- --quick` | 1–3 | ~1 min (derived) |
| ZN identification → `out/zn_log.md` | `npm run zn` | fixed by script | < 1 min (derived) |
| CMA-ES tuning → `out/autotune_checkpoint.json`, `out/autotune_history.csv`, `data/tunedGains.json` | `npm run tune` | 20261126 (optimizer), dev 1–5 (evaluation) | ~2 h 35 m (**measured**) |
| Resume / extend tuning | `npm run tune:resume` / `npm run tune:extend` | same | remainder (derived) |
| Baseline dev costs (printed) | `npm run tune:baselines` | dev 1–5 | ~5 min (derived) |
| Robustness → `out/robustness.md` | `npm run tune:robustness` | dev 1–5 | ~25 min (derived) |
| Ablation → `out/ablation.csv`, `out/ablation-report.md` | `npm run tune:ablation` | dev 1–5 | ~8 min (derived) |
| Benchmark pre-flight → `out/benchmark-dev.csv` | `npm run benchmark -- --dev --steps 30000` | dev 1–5 | ~3–4 min (derived) |
| Held-out benchmark → `out/benchmark.csv`, `out/benchmark.lock` | `npm run benchmark` **once**, or `npm run benchmark -- --allow-rerun` in your own clone | 1001–1020 | 20.4 min (**measured** from the console log file timestamps: file created at start, last written at finish; 8 workers, laptop plugged in) |

The earlier ~53 min figure was derived from 1,280 × 120 s rollouts; it was too
high because the two failing ZN reaction-curve variants terminate early.

The benchmark guard refuses a held-out rerun when either `out/benchmark.lock`
or the tracked `docs/results/benchmark-heldout.lock.json` exists; `--allow-rerun`
is the only bypass and only overwrites the local, gitignored `out/` lock. It
must be reported as a **second attempt**. Held-out seeds 1001–1020 are spent;
attempt 2 would pre-register a fresh set such as 2001–2020.

The headline is the geometric mean of tuned/baseline RMS over the four
stochastic gust scenarios (light, moderate, gusty, strong), with 10,000 paired
bootstrap resamples (seed 424242). All-six scenarios, constant5/mass20, the
robustness grid and the ablation are secondary and were not used to select the
winner.

## Frozen artifact hashes (SHA-256)

| File | Hash | Committed copy |
|---|---|---|
| `data/tunedGains.json` | `3fff4a67fb4070b755f9d435de476a440035c331711951b76f3fea685c6a9ea1` | `data/tunedGains.json` |
| held-out `benchmark.csv` | `6bf8de67f9f14c8ad256f69737b9d5582c6049cf8e057d819493a58f7b9fee3c` | `results/benchmark-heldout.csv` |
| `autotune_history.csv` | `fd1a36331a23c919776433497ba5b8c8df2d3c2f4601a9ec1604bc1c89a0469c` | `results/autotune/autotune_history.csv` |
| `autotune_checkpoint.json` | `5c4d3e6489f01f6cea75aa462ae8a13b599f1358f1f22557da6200e569ec6a1d` | `results/autotune/autotune_checkpoint.json` |
| `zn_log.md` | `4b9fd33e2f4b93c44d83d6aaa120805d7158902b60262707563e886d31b933d4` | `results/zn_log.md` |
| `ablation.csv` | `e73a4e11c02121578805598976660a3ffdfce6e3e76b66fe63a5d29060f32dca` | `results/ablation.csv` |
| `robustness.md` | `3865a21bfce13fd06057dc33138ac90ae12d70ece2065a94b730251700dcfc5b` | `results/robustness.md` |
| `disturbance-quick.csv` | `51b7766d6a4450f5e5bb32943bf5460e50aaa8a693b9d96db98db4715af21b24` | `results/disturbance-quick.csv` |
| `drop-box.csv` (demo) | `6512283ac7943c83902fc4e80280183b0581a717a98934a60231a3a758e49153` | hash only (1.3 MB not committed) |
| `hover.csv` (demo) | `6e04b294bde2a15c7fe1f67a3edbf628b0d94351ffcc916ed8bbb0cc8ceb6d85` | hash only (14.7 MB) |
| `flight.csv` (demo) | `bb881d0f57088044e55a530d1d53feab07fcbc64ab799a8e05cce8c244e4a442` | hash only (43.7 MB) |
| `disturbance.csv` (demo) | `354b8af2cb373697fe40b93eb84130cc1ee0fdea9165fe256a85bde0f4eafa4ae` | hash only |

Verify a regenerated file with `Get-FileHash <path> -Algorithm SHA256`.

## Not reproducible here

The slow suite runs only in CI (25-minute timeout); the large demo traces are
not committed; there is no hardware/ESC/motor-current model, no actuator
latency in the nominal plant, and no hardware validation. See
[tuning.md](tuning.md) for the pre-registered protocol, all deviations and the
honest limitations attached to every claim.

## Seed registry

| Block | Purpose | Status |
|---|---|---|
| 1–5 (`DEV_SEEDS`) | Diagnostics, estimator comparison, dev cost, smoke runs | Used; never reported as held-out evidence |
| 1001–1020 | v1.0 one-shot held-out benchmark | **Spent and frozen**; never rerun |
| 2001–2020 | **v1.2 one-shot held-out** (`docs/v1.2-protocol.md`) | **Reserved and unused** |
| 20261126 | CMA-ES optimiser seed for `data/tunedGains.json` | Spent; do not re-tune with it |
| 424242 | Bootstrap resample seed | Reporting only |

The v1.1 estimator evaluation used dev seeds 1–5 only. No threshold, gain or
estimator default was chosen using 2001–2020. If a future evaluation on
2001–2020 fails, the failure is reported; no tuning is performed on those seeds.

## v1.1 commands

```bash
npm run bench:hotloop        # deterministic single-thread throughput (median of 5)
npm run report:estimator     # dev-seed estimator comparison, no held-out seeds
npm run validate:calibration # calibration metadata and SHA-256 checks
```

All three are diagnostics. None changes tuned gains or frozen evidence.

## v1.2 commands

```bash
npm run report:rejection  # dev-only paired turbulence/off harness, seeds 1-5
```

The script refuses any seed outside 1–5 and prints a `DEV SMOKE` note when
`--steps` differs from the protocol's 120,000. It writes no artifacts, sets no
thresholds and never runs held-out seeds. Example smoke run:

```bash
npm run report:rejection -- --seeds 1 --scenario turb-light \
  --feedback truth --gains default --steps 12000
```

The full protocol run uses the defaults (all four scenarios, all four feedback
modes, both gain sets, seeds 1–5, 120,000 steps) and is only needed for the M4
gate and the M7 held-out report. The held-out runner is added in M7 behind its
own one-shot lock; it must not be improvised by passing held-out seeds here.
