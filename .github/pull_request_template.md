## What changed

<!-- One or two sentences. Link the issue if there is one. -->

## Checklist

- [ ] `npm run typecheck` passes (both tsconfigs)
- [ ] `npm test` passes
- [ ] `src/core/` is untouched (or the PR explains why it must change, and
      includes a digest test proving bit-identity)
- [ ] No new runtime dependency
- [ ] No held-out seed was run (1001–1020 and 3001–3020 are spent;
      2001–2020 are reserved)
- [ ] If this changes an ops command path, it still goes through `SafetyGate`
- [ ] Docs updated if behaviour, results or status changed

## Evidence / verification

<!-- Commands run, seeds used (dev only), hashes, screenshots for viewer changes. -->
