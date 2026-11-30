# Status

**v1.2 M0 guardrails in progress.** The v1.2 physics layers are not started.

| Item | State |
|---|---|
| Latest release | v1.1.0, tag `ed24b72`, now on `origin` (pushed by the maintainer) |
| Remote | `origin/main`, `origin/feat/v1.1-viewer` and tag `v1.1.0` present |
| Frozen evidence | All v1.0.0 artifacts re-verified byte-identical at v1.1 |
| Fast suite | ~35 s, green |
| Slow suite | ~102 s, green |
| Typecheck / build | Green |
| Browser QA | **Not performed by the agent**; human sign-off outstanding |
| Estimator protocol | `docs/estimation-protocol.md`, frozen with post-results Amendment A |
| Seeds 2001–2020 | Reserved for v1.2, unused |
| Seeds 1001–1020 | Frozen, never rerun |
| v1.2 gate | `tests/v12ByteIdentity.test.ts` pins both v1.1 digests |

## Outstanding for v1.2

1. M1: write and commit `docs/v1.2-protocol.md` **before** any threshold-setting run.
2. M2–M5: Dryden, paired metrics harness, observer, conditional INDI.
3. M7: one-shot held-out run on 2001–2020, then tag `v1.2.0` locally.
4. Human browser QA against `docs/viewer.md` still outstanding from v1.1.

## Known limitations

See `docs/release-notes-v1.1.0.md`: placeholder sensor sigmas, ES-EKF mag
small-angle yaw approximation, complementary filter ignores linear
acceleration, and tuned gains degrade on light-wind estimated feedback.
