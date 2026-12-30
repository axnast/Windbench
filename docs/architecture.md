# Architecture

## Roadmap boundary (as of v1.2.0)

v1.2 shipped as **Dryden turbulence plus an evaluated translational
disturbance observer (TDOB)**, both opt-in and off by default. The
pre-registered M4 gate failed on dev seeds, so TDOB was not adopted and
rotational INDI (M5) was skipped; held-out seeds 2001–2020 remain unused. See
[v1.2-results.md](v1.2-results.md). Aerodynamic effects — flapping,
inflow/vortex-ring and ground effect — are deferred until real calibration data
exists, or must be shipped as clearly labelled placeholder-only opt-in layers.

This map describes the code that exists today. The pre-registered M6 protocol,
results and limitations remain in [tuning.md](tuning.md); reproduction commands
and hashes are in [REPRODUCE.md](REPRODUCE.md).

## Module map

| Area | Modules | Role |
|---|---|---|
| Core math | `src/core/math/{vec3,quat,mat3,matrixN}.ts`, `src/core/{integrator,rigidBody,energy}.ts`, `src/core/validation.ts` | Pure vector/quaternion/matrix primitives, fixed-step integrator, rigid-body state/energy diagnostics, identity-based validation memo and small ES-EKF matrix helpers. |
| Multirotor | `src/core/multirotor/{config,dynamics,motors,mixer,mixerPlan,ground}.ts` | Airframe configuration + `validateConfig`, rotor lag/thrust model, cached wrench mixing geometry, ground contact. |
| Control | `src/core/control/{types,pid,attitude,position,controller}.ts` | Cascade position → velocity → attitude → rate, integral separation/dwell/release and trim. |
| Disturbance | `src/core/disturbance/{prng,seeds,noise,wind,battery,payload,scenario,step,types}.ts` | Seeded xoshiro128**/splitmix32 streams, sensor noise, wind, battery sag, payload, scenario builder and the measurement/plant boundary. |
| Sensing / estimation | `src/core/sensing/{types,specificForce,rawSensors,complementary,eskf,estimator}.ts` | Opt-in IMU/baro/GPS/mag streams and two pure estimators behind one interface. Disabled by default. |
| Signal processing | `src/core/signal/fft.ts` | Pure radix-2 FFT used by the viewer's spectrum panel. |
| Simulation loop | `src/core/simulation/loop.ts` | `simulateStep`: the single pure step used by the viewer, demos, tuning cost and benchmark. Optional estimator path sits between disturbance and controller. |
| Tuning | `src/core/tuning/{protocol,params,cost,cmaes,rng,stats,zieglerNichols,benchmarkGuard}.ts` | Pre-registered scenarios/headline, 9-D gain vector, cost suite, CMA-ES with full checkpoint, paired bootstrap statistics, ZN baselines and the pure one-shot guard. |
| Viewer | `src/viewer/{main.ts,sim/,ui/,scene/,plots/,state/,input/}` | Runner/timeline, DOM controls and gain presets, Three.js scene, telemetry plots, versioned shareable URL state, Gamepad mapping. Holds all browser and rendering concerns. |
| Scripts | `scripts/` | I/O shells: demos, `zn`, `autotune`, `benchmark`, `ablation`, `robustness`, `scoreBaselines`. They call core functions; they own files, workers and console output. |

## One simulation step

```mermaid
flowchart LR
  S[CoreState: true plant state + controller memory] --> M[measurementOf: truth]
  M --> D{disturbance active?}
  D -- yes --> DS[disturbanceStep: sensor noise + wind/battery/payload]\n[trueConfig + environment]
  D -- no --> L
  DS --> E{estimator enabled?}
  E -- yes --> ES[estimatorStep: raw sensors to estimated Measurement]
  E -- no --> L
  ES --> L{measurement latency > 0?}
  L -- yes --> B[opt-in delay buffer: controller sees older measurement]
  L -- no --> C
  B --> C[controllerStepDetailed: nominal config + gains]
  C --> X[mixDetailed: wrench to motor commands]
  X --> P[stepMultirotorDetailed: trueConfig, motor tau, drag, wind]
  P --> G[ground contact when enabled]
  G --> N[new CoreState: state, controller, disturbance memory]
```

The controller and mixer never see `trueConfig`, plant overrides or wind: those
affect only the plant and the disturbed measurement. Actuator latency stays
zero; only sensor-to-controller latency is opt-in, and at zero it returns the
same measurement object as before.

## Purity and determinism boundary

- Everything under `src/core` is DOM-free and I/O-free: state is passed in and
  out explicitly, inputs are `readonly`, and the same inputs give the same
  Float64 results. Browser code lives only in `src/viewer`; file access,
  workers and `Date` live only in `scripts/`.
- Randomness is seeded. PRNG streams are split by scenario and seed, and worker
  results are merged in seed order, so parallelism does not change the result.
- Disturbances are off by default. With all models disabled, the runner follows
  the pre-M5 code path exactly (frozen digest below).
- Measurement latency is opt-in; at zero no history is allocated and no digest
  changes. Tuning, robustness and ablation use dev seeds 1–5 only. The held-out
  benchmark's post-hoc robustness block reuses held-out seeds 1001–1005 after
  the headline (documented in [tuning.md](tuning.md)); it never feeds
  selection.

## Invariants and the tests that pin them

| Invariant | Test |
|---|---|
| All-off flight is bit-identical to the pre-M5 code path; Float64LE digest `8ed20e2ed39d155e248b688c3e70a1e4a5f440640c498bd5a5908ca791d9444b` | `tests/helpers/legacyTrace.ts`, `tests/disturbanceRegression.test.ts` |
| Zero measurement latency is byte-identical and allocates no history | `tests/measurementLatency.test.ts`, `tests/tuningCost.test.ts` |
| Default/all-off gain path and the committed presets agree exactly | `tests/viewerPresets.test.ts`, `tests/controlCascade.test.ts` |
| CMA-ES resume from a full JSON checkpoint is bit-identical | `tests/cmaes.test.ts` |
| Closed-loop and integrator results are deterministic for identical inputs | `tests/controlCascade.test.ts`, `tests/integrator.test.ts` |
| Scenario seeds and PRNG streams are reproducible | `tests/disturbanceSeeds.test.ts`, `tests/disturbancePrng.test.ts` |
| The headline is pinned to the four gust scenarios; the one-shot record exists and guards reruns | `tests/benchmarkProtocol.test.ts`, `tests/benchmarkGuard.test.ts` |
| Configuration validation rejects impossible airframes | `tests/multirotorConfig.test.ts` |

## Testing strategy

`npm test` is the fast Vitest suite (see [STATUS.md](../STATUS.md) for the
current file/test counts) and is required before every commit alongside
`npm run typecheck` and `npm run build`. `npm run test:slow` runs only in CI
with a 25-minute timeout.
Physics/integrator tests use exact state equality; control and disturbance
tests use tolerances justified in the test file; benchmark statistics tests
use paired bootstrap CIs with fixed resample seeds. No tolerance is loosened
without a written root cause. Held-out results are never used to choose a
candidate.

## How to extend it

- **Airframe:** describe geometry in JSON, convert with the config builder and
  `validateConfig`, then fly a 5 m step with default gains before any tuning.
  Committed tuned gains apply to the default hex only; any new airframe needs
  its own tuning run. See [airframes.md](airframes.md) for the airframe JSON
  schema.
- **Disturbance:** add a pure, seeded module under `src/core/disturbance`, extend
  `types.ts`, the scenario builder and `step.ts`, and keep all models off by
  default. The all-off digest must remain unchanged.
- **Controller term:** add the field to `control/types.ts`, thread it through
  the relevant loop and slider spec, and keep the default value equal to the
  existing behaviour. Any change to default arithmetic invalidates the frozen
  digest and the held-out result.

## Honest limitations

Plant constants are placeholders, not a calibrated airframe; nominal actuator
latency is zero; motor/ESC current and voltage-sag limits are absent from the
nominal plant; ground contact is simple; the 9-D gain vector and the held-out
protocol apply to the default hex only; 20 held-out seeds sample one wind
realization family, not other wind models; there is no hardware validation;
large demo traces are not committed. See
[tuning.md](tuning.md#limitations-state-these-with-every-claim) for the
limitations attached to every published number.
