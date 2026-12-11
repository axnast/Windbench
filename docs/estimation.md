# Estimation and raw sensing

v1.1 adds an **opt-in** sensing chain between the simulator truth and the controller:

```text
truth state → raw sensors → estimator → Measurement → controller
```

With sensing off, the controller receives the same measurement object as v1.0.0 and every existing digest is unchanged.

## Coordinate conventions

See `docs/conventions.md`. World is Z-up ENU-like, body is FLU, quaternions are scalar-first Hamilton and rotate body vectors into world vectors.

## Raw sensor model

`src/core/sensing/rawSensors.ts` generates four streams from four independent PRNG offsets, so enabling a new stream cannot shift the wind or legacy-sensor streams.

| Sensor | Rate | Measurement |
|---|---:|---|
| IMU gyro | 1000 Hz | `ω_body + b_g + σ_g·N(0,1)` |
| IMU accelerometer | 1000 Hz | `f_body + b_a + σ_a·N(0,1)` |
| Barometer | 50 Hz | `z + b_baro + σ_baro·N(0,1)` |
| GPS | 10 Hz | position and velocity in world ENU |
| Magnetometer | 50 Hz | yaw-like heading, wrapped to `[-π, π]` |

Biases are random walks: `b ← b + σ_walk·√dt·N(0,1)`. All sigmas are **illustrative placeholders**, not measured hardware specifications.

The accelerometer measures specific force, not acceleration:

```text
f_b = (F_motor_b + F_drag_b) / m_true
```

Gravity is absent; estimators add it back. Low-rate samples are sample-and-held, and `RawSensors.fresh` tells the estimator which values are new. This is essential: correcting on held GPS data at 1 kHz would badly bias the solution.

Legacy `SensorParams` noise and raw sensors are mutually exclusive; the validator throws when both are enabled.

## Complementary filter

### Attitude

```text
v_est  = R(q)ᵀ · [0,0,1]
a_n    = normalize(accel - b_a)
e      = a_n × v_est
ω_corr = accelKp·e
b_g   -= accelKi·e·dt        (clamped to maxGyroBias)
q     ← normalize(q + dt·0.5·q ⊗ [0, ω_raw - b_g + ω_corr])
```

Magnetometer heading adds `magKp·wrap(ψ_meas - ψ̂)` to body-z rate. The accelerometer correction is skipped when `|a|` is outside `[0.5, 2.0]·9.81` (free fall or impact).

**Important:** `accelKp = 0.3`, not a more aggressive value. A 1 kHz controller produces several m/s² of linear acceleration; a high gain interprets that acceleration as tilt and destabilises the closed loop. The dev report (below) records this finding.

### Position and velocity

```text
a_world = R(q)·(accel - b_a) + [0,0,-9.81]
v      += a_world·dt
p      += v·dt + 0.5·a_world·dt²
```

Corrections happen only on fresh samples. Barometer altitude is **skipped on GPS steps** so the two vertical measurements are not double-counted. Baro bias is learned slowly (`0.001` per fresh sample) and is checked by a 60 s test.

Defaults: `accelKp 0.3`, `accelKi 0.05`, `magKp 0.4`, `baroKp 0.05`, `gpsPositionKp 0.35`, `gpsVelocityKp 0.5`, `maxGyroBias 0.2`.

## Error-state Kalman filter

Nominal state: `p(3), v(3), q(4), b_g(3), b_a(3)`. Error state: `δp, δv, δθ, δb_g, δb_a` (15).

Propagation:

```text
a_w = R(q)·(accel - b_a) + g
p  += v·dt + 0.5·a_w·dt²
v  += a_w·dt
q   = normalize(q ⊗ exp((gyro - b_g)·dt/2))

F[δp,δv]  = I·dt
F[δv,δθ]  = -R·skew(accel-b_a)·dt
F[δv,δb_a]= -R·dt
F[δθ,δθ]  = I - skew(gyro-b_g)·dt
F[δθ,δb_g]= -I·dt
P = F·P·Fᵀ + Q
```

Updates use the Joseph form and symmetrise afterwards:

```text
S = H·P·Hᵀ + R
K = P·Hᵀ·S⁻¹
P = (I-KH)·P·(I-KH)ᵀ + K·R·Kᵀ
```

Barometer, GPS position and GPS velocity use standard selector matrices. The magnetometer uses a scalar small-angle yaw update about body z; this is an approximation valid below the controller's 30° tilt limit. Baro bias is **not** in the ES-EKF state in v1.1; the complementary filter has one because it is cheap there.

The filter resets when any covariance diagonal is non-positive, when a state is non-finite, or when the position covariance trace exceeds `1e8`.

## Gates

`npm test` covers static attitude, known tilt, gyro-bias learning, baro offset, GPS dropout, determinism, covariance symmetry and no-NaN stress. `npm run test:slow` adds a 5-seed consistency check. The closed-loop requirement is no failures on dev seeds 1–5 in the report below.

## Dev report

```bash
npm run report:estimator
```

30 s rollouts, dev seeds 1–5, scenarios light/moderate/gusty/strong. Typical RMS (m), averaged over seeds:

| Scenario | Truth | Legacy | Complementary | ES-EKF |
|---|---:|---:|---:|---:|
| light | 1.06 | 1.05 | 1.19 | 1.13 |
| moderate | 3.27 | 3.28 | 3.63 | 3.31 |
| gusty | 3.97 | 3.97 | 4.56 | 4.01 |
| strong | 6.30 | 6.30 | 6.96 | 6.33 |

Both estimators are usable but slightly worse than truth, as expected. These are **dev-seed diagnostics**, not a benchmark, not pre-registered, and never use held-out seeds 1001–1020.

> **Protocol gap (recordkeeping).** This report is a 30 s diagnostic: it prints
> RMS, max tilt, jitter and failure counts only. The 60 s horizon and the
> `attErrRms` / `posErrRms` / `velErrRms` metrics defined in
> `docs/estimation-protocol.md` §4–§5 are not emitted by the current script, so
> criteria 3–5 of that protocol's acceptance rule cannot be regenerated from
> this repository. The recorded pass/fail table in its Amendment A is kept as
> evidence of the original evaluation, not as something the current command
> reproduces.

## Limitations

- Sensor sigmas are placeholders; no measured hardware data is used.
- Initial xy position comes from GPS or the origin assumption; there is no map or visual odometry.
- The magnetometer is modelled as heading, not a 3-axis field vector.
- No temperature calibration, vibration rectification, or sensor time synchronisation errors.
- Estimation does not change the tuning protocol; estimator-aware tuning requires a new pre-registered protocol.
