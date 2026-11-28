# Calibration dataset

This directory holds the **measurements** that v1.3 will use to identify model parameters. It deliberately holds no fitted parameters: a value that was not measured is `null` and is listed in `gaps`.

## Layout

- `schema.json` — record schema v1.
- `manifest.json` — index of datasets with hashes and locations.
- `templates/` — required CSV column headers.
- `airframes/`, `motors/`, `props/`, `flights/` — per-item `metadata.json`.

Large raw files are not committed. Put them in the git-ignored `calibration/raw/`, or use an `external://` path in the manifest.

## Safety

- Restrain the airframe when running motors; fit propeller guards.
- Use a current-limited supply or a charged battery with a fuse.
- Keep clear of the prop disc and allow motors to stop before handling.

## Procedures

| Record | How to measure |
|---|---|
| `mass_inertia.csv` | Weigh the complete airframe. Locate the COM by balance. Measure inertia with a bifilar/torsion pendulum or CAD plus point-mass approximation, and state the method. |
| `thrust-stand.csv` | Sweep throttle from 0 to full in small steps at a fixed voltage; record thrust, torque, current, rpm and temperature. Oversample the hover band. |
| `motor-step.csv` | Apply a step command at the intended control rate and record rpm/thrust versus time. This identifies actuator lag. |
| `battery.csv` | Apply a known load profile and log voltage, current, SoC and temperature. |
| `flight-log.csv` | Log time-aligned IMU, barometer, GPS, magnetometer and actuator outputs; include frames and rates in metadata. |

## Units and frames

SI throughout. World is ENU-like (Z-up); body is FLU. Quaternions, if present, are scalar-first Hamilton. Convert before committing; do not record imperial values.

## Adding a record

1. Copy the relevant template and fill it.
2. Add a `metadata.json` with the required fields from `schema.json`.
3. Add the file to `manifest.json` with its SHA-256 and byte count.
4. Run `npm run validate:calibration`.

## Gap policy

A missing measurement is written as `null` and its name is added to the record's `gaps` array. Never estimate, infer or copy a value from a similar aircraft. Gaps are reported by the validator and tracked into v1.3.

## Privacy and licensing

Flight logs must be de-identified before commit. Every record needs a `license` field. Prefer processed tables in the repository and keep raw logs external.
