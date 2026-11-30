# Estimator evaluation protocol (v1.1)

Status: **frozen before evaluation**. Written 2026-11-30. This document is the
contract for all estimator comparisons from this point forward. It is not a
tuning protocol and does not change the M6 cost or the held-out evidence.

## Amendment A — 2026-11-30 (after results were seen)

The numeric thresholds in §6 were **set after the dev-seed 1–5 results were
seen**, not before them. The evaluation was blind only with respect to the
reserved seeds 2001–2020, which were never run or used to choose a threshold,
gain or gain-set. No floor on small baselines was added: the rule is unchanged
and the tuning-light failures below are reported as failures.

If this protocol is ever evaluated on 2001–2020, any estimator that fails the
§6 rule on those seeds is **reported as a failure**. There is no tuning,
threshold adjustment, gain change or re-selection on 2001–2020; those seeds are
reserved for a future pre-registered protocol, not for repair of this one.

### Results under the rule as written

| Gain set | Scenario | Complementary | ES-EKF |
|---|---|---|---|
| default | light / moderate / gusty / strong | PASS ×4 | PASS ×4 |
| tuned | light | **FAIL** (ratio 1.79) | **FAIL** (ratio 1.60) |
| tuned | moderate / gusty / strong | PASS ×3 | PASS ×3 |

Both tuned-light failures are solely criterion 2 (`rms <= 1.5 × rms(truth)`):
`failures == 0` and all three estimation-error criteria pass in every cell.
This corrects an earlier verbal report that claimed ES-EKF passed all four
tuned scenarios.

## 1. Scope

Evaluate the two v1.1 estimators against truth feedback and legacy sensor
noise, for two fixed gain sets, on dev seeds only.

- Estimators: **complementary** and **error-state EKF** (ES-EKF).
- Gain sets: (a) `defaultControllerParams(makeHex({ groundPlane: true }))`,
  (b) the gains in `data/tunedGains.json` ("v1-tuned"). Both are read, never
  modified.
- Feedback modes: **truth**, **legacy**, **complementary**, **eskf**.
- Scenarios: `light`, `moderate`, `gusty`, `strong` from
  `src/core/disturbance/scenario.ts`. `calm` and the mass/mismatch terms are
  out of scope for this report; they remain covered by the M6 suite.
- Sensor model: `DEFAULT_RAW_SENSOR_PARAMS` from `src/core/sensing/types.ts`
  (realistic placeholder sigmas, not measured hardware data). Legacy mode uses
  `DEFAULT_SENSOR_PARAMS`.
- Battery: `REALISTIC_PACK`, enabled, starting SoC 1. Payload: none.

## 2. Seeds

| Block | Use | Status |
|---|---|---|
| 1001–1020 | v1.0 held-out benchmark | **Frozen, never rerun** |
| 2001–2020 | Reserved for a future *new* pre-registered estimator tuning protocol | **Reserved and unused** |
| 1–5 (`DEV_SEEDS`) | All evaluation in this report | Used |

No rerun, selection, or early stopping on any held-out or reserved block is
permitted. This protocol does not tune gains; it only compares fixed ones.

## 3. Frozen estimator defaults

These are the values in `src/core/sensing/types.ts` at tag `v1.1.0`. They may
not be changed without a new pre-registered protocol.

### `ComplementaryParams` / `COMPLEMENTARY_DEFAULTS`

| Field | Value | Unit |
|---|---:|---|
| `accelKp` | 0.3 | rad/s per rad |
| `accelKi` | 0.05 | rad/s² per rad |
| `magKp` | 0.4 | rad/s per rad |
| `baroKp` | 0.05 | 1 per fresh sample |
| `gpsPositionKp` | 0.35 | 1 per fresh sample |
| `gpsVelocityKp` | 0.5 | 1 per fresh sample |
| `maxGyroBias` | 0.2 | rad/s |

`accelKp = 0.3` was selected on **dev seeds 1–5 only** via
`npm run report:estimator`. The earlier value 2.0 produced closed-loop
divergence on those seeds because a 1 kHz controller's linear acceleration was
interpreted as tilt. No held-out or reserved seed informed this choice.

### `EskfParams` / `ESKF_DEFAULTS`

| Field | Value |
|---|---:|
| `gyroNoise` | 0.005 |
| `accelNoise` | 0.08 |
| `gyroBiasNoise` | 1e-4 |
| `accelBiasNoise` | 1e-3 |
| `baroNoise` | 0.3 |
| `gpsPositionNoise` | 0.5 |
| `gpsVelocityNoise` | 0.1 |
| `magNoiseRad` | 0.01 |
| `initialTiltSigma` | 0.05 |
| `initialYawSigma` | 0.2 |

## 4. Run specification

- Duration: **60 s** = 60,000 steps at `DT = 0.001`.
- Setpoint: hover `[0, 0, 5]`, yaw 0.
- Initial state: position `[0,0,5]`, zero velocity/rates, identity orientation,
  hover motor speeds, see `rollout` in `src/core/tuning/cost.ts`.
- Metrics window: `t >= 10 s` to exclude estimator start-up.
- Execution uses the shared `simulateStep`; no separate "estimator-only"
  integration path is permitted.

## 5. Metrics

Per seed, scenario, gain set and feedback mode:

| Metric | Definition |
|---|---|
| `rms` | `sqrt(mean(|p - p_sp|²))` over the metrics window, m |
| `failures` | count of non-finite state, `|p| > 100 m`, ground contact, or sustained mixer saturation > 0.2 after 5 s |
| `jitter` | standard deviation of per-step motor-speed derivative, rad/s² |
| `maxTilt` | maximum angle between body +z and world +z, rad |
| `attErrRms` | RMS angle between estimated and true body orientation, rad |
| `posErrRms` | RMS `|p_est - p_true|`, m |
| `velErrRms` | RMS `|v_est - v_true|`, m/s |

Reported aggregate is the **arithmetic mean over dev seeds 1–5**. Estimation
error metrics are `null` for truth and legacy feedback.

Both `rms` and `posErrRms` are **3-D Euclidean norms**, not horizontal-only,
and use the same window (steps 10,000–59,999, i.e. `t ∈ [10, 60) s`). They
differ only in their reference point:

- `rms = sqrt(mean(|p_true - [0,0,5]|²))` — truth versus the hover setpoint.
- `posErrRms = sqrt(mean(|p_est - p_true|²))` — estimate versus truth.

They are therefore not expected to be equal. For tuned gains + complementary
on light-wind seed 1 the axis-wise position errors are 0.240 / 0.229 / 0.200 m
(RMS), combining to ≈0.386 m, with mean biases of only 0.002 / 0.020 / 0.037 m.
The 0.380 m is therefore oscillatory estimation noise, not a steady offset; the
cascade's derivative filter and integral action reject much of it, so the
resulting tracking error can be smaller (0.216 m) than the measurement error it
is computed from.

## 6. Acceptance rule

A feedback mode passes a scenario/gain-set cell when **all** hold:

1. `failures == 0` across all five seeds;
2. `rms <= 1.5 × rms(truth)` for the same scenario and gain set;
3. `attErrRms <= 0.1 rad` (≈5.7°);
4. `posErrRms <= 0.5 m`;
5. `velErrRms <= 0.3 m/s`.

There is no pass/fail criterion on jitter or max tilt; they are reported for
context. A cell that fails is reported as failed, not excluded.

## 7. Deliverables

- Console table with all metrics, grouped by gain set and scenario.
- A short summary of how the tuned gains degrade on estimated states, using
  the ratio `rms(estimated) / rms(truth)`.
- Any protocol change requires a dated amendment at the top of this file and
  a new evaluation; it must never be made after looking at results.

## 8. Non-goals

- No gain tuning, no CMA-ES, no new cost weights.
- No new scenario or disturbance model.
- No browser QA, no hardware data, no claim of measured sensor specifications.
