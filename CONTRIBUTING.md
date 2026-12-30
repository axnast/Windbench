# Contributing

Thanks for looking. This is primarily a personal project, so the most useful
contributions are bug reports with a reproduction, corrections to the reported
results, and documentation fixes.

## Read these first

- [`WORKING_RULES.md`](WORKING_RULES.md) — the rules that bind every change:
  frozen v1.0 artifacts are immutable, held-out seeds are never rerun, protocols
  are written before evaluation, `src/core/` stays pure and DOM-free, no new
  runtime dependencies.
- [`docs/architecture.md`](docs/architecture.md) — module map, the purity and
  determinism boundary, and why the core must not change.
- [`STATUS.md`](STATUS.md) — what is actually true right now.

## The rules that most often surprise people

1. **`src/core/` is effectively frozen.** It is pure, deterministic and
   DOM-free. Bit-identity of the frozen digests is a hard requirement, so a core
   change needs a digest test and usually a new protocol — not just a passing PR.
2. **Held-out seeds are spent.** 1001–1020 were used once, 3001–3020 were used
   once. 2001–2020 are reserved and unused. Do not run them.
3. **No new runtime dependencies.** The viewer uses Three.js; nothing else is
   added to the shipped bundle without a maintainer decision.
4. **Failures are reported as failures.** A rule is never changed to make a
   failing cell pass. If a threshold was set after seeing results, that is
   recorded as a dated amendment.
5. **Ops must stay behind the gate.** Any new ops command path goes through
   `SafetyGate`; ops code lives in `src/ops/` (pure) or `src/viewer/ops/` (DOM).

## Workflow

```bash
npm ci
npm run typecheck     # both tsconfigs
npm test              # fast suite
npm run test:slow     # seeded statistics + ops audit/replay (slow, main-only in CI)
npm run build         # production build
```

- Branch per change: `git checkout -b fix/<name>`.
- Small commits, Conventional Commit messages (`fix(ops): …`).
- Open a PR into `main`; CI runs typecheck, the fast suite and a build.
- A PR that touches `src/ops/` or the study code should say what it does to
  determinism and to the frozen evidence.

## FlytBase-derived material

Ops was built from public documentation only. Do not add FlytBase code, API
calls, or claims of affiliation. Any constant derived from their public
materials stays labelled unverified `DESIGN-CHOICE` until it is checked against
the docs (see §10 of `docs/v1.5-ops-protocol.md`).
