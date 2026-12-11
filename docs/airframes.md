# Tune your own drone

The simulator is not limited to the default hex. Describe an airframe in JSON,
check that it flies with the default controller, then run its own tuning job.
The parser and config builder are pure (`src/core/multirotor/airframe.ts`);
the CLI shells only read files and write CSV/JSON.

**Scope:** the committed `data/tunedGains.json`, the ZN baselines, the
robustness/ablation grids and the entire M6 held-out protocol apply to the
**default hex only**. A different airframe needs its own tuning run and is
reported separately. Held-out seeds 1001–1020 are spent and are not used for
new airframes.

## JSON schema

| Field | Required | Type / default | Meaning |
|---|---|---|---|
| `version` | yes | `1` | Schema version. |
| `name` | yes | non-empty string | Used in output filenames and gain metadata. |
| `mass` | yes | positive number | Total mass, kg. |
| `armLength` | yes | positive number | Rotor-hub radius from the centre of mass, m. |
| `rotorCount` | yes | `4`, `6` or `8` | Evenly spaced radial layout (X quad; one rotor on +x for hex/octo). |
| `kT` | yes | positive number | Thrust coefficient N/(rad/s)². |
| `kQ` | yes | positive number | Reaction-torque coefficient N·m/(rad/s)². |
| `maxOmega` | yes | positive number | Rotor speed ceiling, rad/s. |
| `minOmega` | no | `0` | Rotor speed floor, rad/s. |
| `motorTimeConstant` | yes | positive number | First-order motor lag τ, s. |
| `inertia` | no | thin ring from mass/armLength | Row-major 3×3 tensor, kg·m². |
| `drag` | no | `[0.25,0.25,0.4]` / `[0.02,0.02,0.03]` | Object with `linear` and `quadratic` 3-vectors. |
| `groundPlane` | no | `false` | Opt-in single-point contact at z = 0. |

Unknown fields are rejected with their names. Invalid values report the field
path, e.g. `airframe: motors[0].kT must be a finite positive number`. The
converted config is always checked with the same `validateConfig` used by the
viewer, tuning cost and benchmark. Identical rotors are assumed; custom motor
placement is not in this schema.

See [`examples/quad.json`](../examples/quad.json),
[`hex.json`](../examples/hex.json) and [`octo.json`](../examples/octo.json).

## Check the airframe before tuning

```bash
npm run simulate -- --config examples/quad.json
# out/example-quad-simulate.csv; prints overshoot/settling for a 5 m hover
# then a 5 m +x step, at 1 kHz with default controller parameters
```

The mission uses the same `simulateStep` as the viewer and benchmark. It is a
smoke test, not evidence that the airframe is tuned: large overshoot or no
settling means the default gains are unsuitable.

## Tune it

```bash
npm run tune -- --config examples/quad.json --out out/quad-gains.json
npm run tune:resume -- --config examples/quad.json --out out/quad-gains.json
```

The same CMA-ES, cost suite, dev seeds 1–5 and checkpoint/resume logic are
reused; only the config and output paths change. A custom airframe gets its own
`out/autotune_<name>_checkpoint.json` and `out/autotune_<name>_history.csv`, so
the M6 `out/autotune_checkpoint.json` and `data/tunedGains.json` are never
overwritten. Without `--out` the gains are written to
`out/autotune_<name>-gains.json` for a custom airframe (the default hex keeps
`data/tunedGains.json`). The checkpoint and the written gains record the config
SHA-256; resuming with a different config is refused with a clear message. Smoke-only
flags `--max-evals N`, `--steps N` and `--workers N` exist for quick checks and
are not used for reported results.

## Viewer file input

Skipped deliberately: it would require threading arbitrary configs through the
viewer runner and scene, and offers little value over editing a JSON file and
using the CLI. The viewer gain presets remain the committed hex values.
