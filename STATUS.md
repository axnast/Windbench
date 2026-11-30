# Status

**Paused after v1.1.** No v1.2 work is in progress.

| Item | State |
|---|---|
| Latest release | v1.1.0 (tag created locally; final tag target recorded in git) |
| Remote | `origin` untouched; only v1.0.0 exists remotely |
| Frozen evidence | All v1.0.0 artifacts re-verified byte-identical at v1.1 |
| Fast suite | ~35 s, green |
| Slow suite | ~102 s, green |
| Typecheck / build | Green |
| Browser QA | **Not performed by the agent**; human sign-off outstanding |
| Estimator protocol | `docs/estimation-protocol.md`, frozen with post-results Amendment A |
| Seeds 2001–2020 | Reserved, unused |
| Seeds 1001–1020 | Frozen, never rerun |

## Outstanding before v1.2

1. Human browser QA against `docs/viewer.md`.
2. Maintainer to push the branch and tag and publish the release.
3. New pre-registered protocol written **before** any v1.2 evaluation.

## Known limitations

See `docs/release-notes-v1.1.0.md`: placeholder sensor sigmas, ES-EKF mag
small-angle yaw approximation, complementary filter ignores linear
acceleration, and tuned gains degrade on light-wind estimated feedback.
