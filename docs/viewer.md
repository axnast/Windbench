# Viewer guide (v1.1)

## Sensing modes

The **Sensing** section offers three modes:

| Mode | Controller measurement | Compatibility |
|---|---|---|
| Off | Truth (v1.0 behaviour) | Bit-identical to v1.0 |
| Legacy noise | `SensorParams` noise on the measurement | v1.0 disturbed behaviour |
| Raw + estimator | IMU/baro/GPS/mag → estimator → measurement | New in v1.1 |

The estimator selector offers Complementary and Error-state EKF. Both are pure and deterministic; see `docs/estimation.md`. Raw mode replaces the legacy measurement — the two are mutually exclusive.

The position plot shows truth as a solid line, legacy measurement as dotted, and estimates as dashed. The spectrum panel uses the real **50 Hz** telemetry cadence, not the 1 kHz core rate.

## Shareable URLs

The **Copy link** button copies a URL of the form:

```text
https://<host>/windbench/#s=<base64url-json>
```

The payload is version 1 JSON containing the mission, speed, setpoint, preset, full gain set, disturbance settings (including sensing mode and estimator), and view options. It contains **no telemetry, trail history or wall-clock state**. Opening a link starts a fresh flight with the saved configuration.

Validation is strict:

- unknown version → invalid link, defaults are kept;
- non-finite gains → invalid link;
- unknown mission/preset/scenario → safe fallback;
- speed, SoC and altitude are clamped; yaw is wrapped.

On configuration changes the URL is updated with a debounced `history.replaceState`, so browser history is not polluted.

## Frequency plots

The fourth canvas shows a one-sided magnitude spectrum of:

- position tracking error,
- roll / pitch / yaw body rate, or
- motor 1 command.

Signals are taken from the telemetry ring at 50 Hz. The default window is the plot panel's 2/5/10 s setting, Hann-windowed, mean-removed and zero-padded to a power of two. At 5 s the bin width is 0.195 Hz; at 10 s it is 0.098 Hz. Nyquist is **25 Hz**. Do not read the plot as a 1 kHz spectrum.

## Gamepad / RC input

Enable **Gamepad / RC input** and move a stick to command the vehicle in manual mode. Most RC transmitters in joystick mode appear as a Gamepad API device; no driver or dependency is required.

Default mapping (standard gamepad axes):

| Channel | Axis | Invert |
|---|---:|---|
| Roll | 0 | no |
| Pitch | 1 | no |
| Yaw | 2 | no |
| Throttle | 3 | no |

Deadband and expo are applied to each axis. Disconnecting sends a neutral command and shows a status message; the vehicle holds its current setpoint rather than snapping to the origin. Toggling the feature off leaves mission controls available again.

**Out of scope:** radios that expose only a proprietary WebHID/WebSerial protocol. WebHID/WebSerial is deferred until a specific device can be tested.

## Browser QA checklist

- [ ] Default load has no console errors and sensing mode is Off.
- [ ] Presets, sliders, missions, pause/step/speed/reset all work.
- [ ] Legacy sensing reproduces the v1.0 position overlay.
- [ ] Raw + complementary and raw + ES-EKF produce finite, plausible flights.
- [ ] Toggling back to Off restores the v1.0 path.
- [ ] Copy link → new tab reproduces the saved configuration.
- [ ] Invalid hash → defaults, no crash.
- [ ] Spectrum panel renders and labels 50 Hz.
- [ ] Gamepad disconnect produces a neutral command.
