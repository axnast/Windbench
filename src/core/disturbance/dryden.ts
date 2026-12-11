/**
 * Dryden turbulence: a deterministic, opt-in wind sub-model.
 *
 * Spectra and length scales follow MIL-F-8785C low-altitude formulas, with the
 * hover altitude (5 m) as the reference. The three shaping filters are exact
 * continuous-time systems:
 *
 *   u:  H(s) = sigma_u * sqrt(2U/L_u) / (s + U/L_u)
 *   q:  H(s) = sigma_q * sqrt(L_q/U) * (1 + sqrt(3) * tau_q * s)
 *                                    / (1 + tau_q * s)^2     q in {v, w}
 *
 * `|H(jw)|^2` is the printed Dryden PSD for a unit two-sided white-noise
 * input, and each channel's stationary variance is sigma_q^2 (one-sided PSD
 * convention). The second-order filter uses the realisation
 *
 *   x1' = x2
 *   x2' = -x1/tau^2 - 2*x2/tau + n
 *   y   = (k/tau^2)*x1 + (sqrt(3)*k/tau)*x2
 *
 * Both channels are discretised exactly at the filter update rate with the
 * van Loan method: F = exp(A*dt) and Q = integral(exp(A*t)*B*B^T*exp(A^T*t)).
 * The 4x4 exponential is computed with fixed-step scaling and squaring using
 * only +, -, *, /, so repeated runs are byte-identical on the same engine.
 *
 * Nothing here consumes a PRNG draw while turbulence is disabled, and the
 * stream is independent of the v1.1 OU/sensor streams.
 */

import { validateOnce } from "../validation";
import { createPrng, nextGaussian3 } from "./prng";
import type { DrydenParams, TurbulenceState } from "./types";
import type { Vec3 } from "../math/vec3";

type Matrix = readonly (readonly number[])[];

function assertFinite(name: string, value: number): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${name} must be a finite number`);
  }
}

export function validateDrydenParams(params: DrydenParams): void {
  if (typeof params.enabled !== "boolean") {
    throw new RangeError("wind.turbulence.enabled must be a boolean");
  }
  assertFinite("wind.turbulence.sigmaW", params.sigmaW);
  assertFinite("wind.turbulence.referenceAirspeed", params.referenceAirspeed);
  assertFinite("wind.turbulence.altitude", params.altitude);
  assertFinite("wind.turbulence.rateHz", params.rateHz);
  if (params.sigmaW <= 0) throw new RangeError("wind.turbulence.sigmaW must be positive");
  if (params.referenceAirspeed <= 0) {
    throw new RangeError("wind.turbulence.referenceAirspeed must be positive");
  }
  if (params.altitude <= 0) throw new RangeError("wind.turbulence.altitude must be positive");
  if (params.rateHz <= 0) throw new RangeError("wind.turbulence.rateHz must be positive");
}

function multiply(a: Matrix, b: Matrix): number[][] {
  const rows = a.length;
  const inner = b.length;
  const cols = b[0]?.length ?? 0;
  const result: number[][] = [];
  for (let row = 0; row < rows; row++) {
    const values: number[] = [];
    for (let col = 0; col < cols; col++) {
      let sum = 0;
      for (let k = 0; k < inner; k++) sum += a[row]![k]! * b[k]![col]!;
      values.push(sum);
    }
    result.push(values);
  }
  return result;
}

/** Matrix exponential by scaling, truncated Taylor series, then squaring. */
function expm(matrix: Matrix): number[][] {
  const size = matrix.length;
  let norm = 0;
  for (const row of matrix) {
    let rowSum = 0;
    for (const value of row) rowSum += Math.abs(value);
    norm = Math.max(norm, rowSum);
  }
  let squarings = 0;
  while (norm > 0.25) {
    norm /= 2;
    squarings++;
  }
  const scale = Math.pow(2, squarings);
  const scaled: number[][] = matrix.map((row) => row.map((value) => value / scale));
  let term: number[][] = [];
  let result: number[][] = [];
  for (let row = 0; row < size; row++) {
    const identity: number[] = [];
    for (let col = 0; col < size; col++) identity.push(row === col ? 1 / scale : 0);
    term.push(identity);
    result.push([...identity]);
  }
  for (let order = 1; order <= 18; order++) {
    term = multiply(term, scaled).map((row) => row.map((value) => value / order));
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < size; col++) result[row]![col]! += term[row]![col]!;
    }
  }
  for (let pass = 0; pass < squarings; pass++) result = multiply(result, result);
  return result;
}

interface FirstOrderFilter {
  readonly innovation: number;
  readonly decay: number;
  readonly gain: number;
}

interface SecondOrderFilter {
  readonly f00: number;
  readonly f01: number;
  readonly f10: number;
  readonly f11: number;
  readonly l00: number;
  readonly l10: number;
  readonly l11: number;
  readonly c1: number;
  readonly c2: number;
}

interface DrydenConstants {
  readonly u: FirstOrderFilter;
  readonly v: SecondOrderFilter;
  readonly w: SecondOrderFilter;
}

function firstOrder(tau: number, dt: number, gain: number): FirstOrderFilter {
  const decay = Math.exp(-dt / tau);
  // van Loan for a 1x1 system: Q = (1 - decay^2) * tau / 2.
  const innovation = Math.sqrt(Math.max(0, (1 - decay * decay) * tau / 2));
  return { decay, innovation, gain };
}

function secondOrder(tau: number, dt: number, sigma: number): SecondOrderFilter {
  const k = sigma * Math.sqrt(tau); // sigma * sqrt(L/U)
  const invTau = 1 / tau;
  const invTau2 = invTau * invTau;
  // van Loan block matrix [[A, B B^T], [0, -A^T]] * dt, A = [[0,1],[-1/t^2,-2/t]].
  const m: number[][] = [
    [0, dt, 0, 0],
    [-invTau2 * dt, -2 * invTau * dt, 0, dt],
    [0, 0, 0, invTau2 * dt],
    [0, 0, -dt, 2 * invTau * dt],
  ];
  const exp = expm(m);
  const f00 = exp[0]![0]!;
  const f01 = exp[0]![1]!;
  const f10 = exp[1]![0]!;
  const f11 = exp[1]![1]!;
  // The top-right block is G = Qd·F^-T, so the discrete process covariance is
  // Qd = G·F^T (G is not symmetric). Average the two equivalent cross-term
  // expressions to keep Qd exactly symmetric for the Cholesky factor.
  const g00 = exp[0]![2]!;
  const g01 = exp[0]![3]!;
  const g10 = exp[1]![2]!;
  const g11 = exp[1]![3]!;
  const q00 = g00 * f00 + g01 * f01;
  const q01 =
    0.5 * (g00 * f10 + g01 * f11 + g10 * f00 + g11 * f01);
  const q11 = g10 * f10 + g11 * f11;
  // Lower Cholesky factor L of Qd: the noise enters as L·[n1, n2].
  const l00 = Math.sqrt(Math.max(0, q00));
  const l10 = l00 > 0 ? q01 / l00 : 0;
  const l11 = Math.sqrt(Math.max(0, q11 - l10 * l10));
  return {
    f00, f01, f10, f11,
    l00, l10, l11,
    c1: k * invTau2,
    c2: Math.sqrt(3) * k * invTau,
  };
}

const constantsCache = new WeakMap<DrydenParams, DrydenConstants>();
/** Validated core-steps-per-update, keyed by params then dt. */
const scheduleCache = new WeakMap<DrydenParams, Map<number, number>>();

function stepsPerUpdateFor(params: DrydenParams, dt: number): number {
  let byDt = scheduleCache.get(params);
  if (byDt === undefined) {
    byDt = new Map();
    scheduleCache.set(params, byDt);
  }
  const cached = byDt.get(dt);
  if (cached !== undefined) return cached;
  // The van Loan discretisation is built for 1/rateHz. A core step that does
  // not divide that period would silently change the realised update rate, so
  // reject it instead of running a different process than requested.
  const steps = Math.round(1 / (params.rateHz * dt));
  if (steps < 1 || Math.abs(steps * dt * params.rateHz - 1) > 1e-9) {
    throw new RangeError(
      `turbulence rateHz=${params.rateHz} is not representable at dt=${dt} s; ` +
        `choose a dt that divides ${1 / params.rateHz} s`,
    );
  }
  byDt.set(dt, steps);
  return steps;
}

/**
 * MIL-F-8785C low-altitude length scales and sigmas, computed once per
 * parameter object. Horizontal sigma is derived from sigmaW as specified by
 * the v1.2 protocol, not chosen at runtime.
 */
export function drydenConstants(params: DrydenParams): DrydenConstants {
  validateOnce(params, validateDrydenParams);
  const cached = constantsCache.get(params);
  if (cached !== undefined) return cached;

  const heightFeet = params.altitude / 0.3048;
  const shape = 0.177 + 0.000823 * heightFeet;
  const lengthW = params.altitude;
  const lengthU = params.altitude / Math.pow(shape, 1.2);
  const sigmaU = params.sigmaW / Math.pow(shape, 0.4);
  const uSpeed = params.referenceAirspeed;
  const dtUpdate = 1 / params.rateHz;

  const constants: DrydenConstants = {
    u: firstOrder(lengthU / uSpeed, dtUpdate, sigmaU * Math.sqrt(2 * uSpeed / lengthU)),
    v: secondOrder(lengthU / uSpeed, dtUpdate, sigmaU),
    w: secondOrder(lengthW / uSpeed, dtUpdate, params.sigmaW),
  };
  constantsCache.set(params, constants);
  return constants;
}

export function initialTurbulenceState(seed: number): TurbulenceState {
  return {
    prng: createPrng(seed),
    u: 0,
    v: [0, 0],
    w: [0, 0],
    stepsSinceUpdate: 0,
    lastWind: [0, 0, 0],
  };
}

export interface DrydenStepResult {
  readonly state: TurbulenceState;
  readonly wind: Vec3;
}

function advanceSecondOrder(
  state: readonly [number, number],
  filter: SecondOrderFilter,
  n1: number,
  n2: number,
): readonly [number, number] {
  const x0 = state[0]!;
  const x1 = state[1]!;
  return [
    filter.f00 * x0 + filter.f01 * x1 + filter.l00 * n1,
    filter.f10 * x0 + filter.f11 * x1 + filter.l10 * n1 + filter.l11 * n2,
  ];
}

/**
 * Advance one core step. The shaping filters update at `rateHz`, zero-order
 * held between updates. Disabled callers never reach this function, so it
 * consumes PRNG draws only when turbulence is active.
 */
export function drydenStep(
  state: TurbulenceState,
  params: DrydenParams,
  dt: number,
): DrydenStepResult {
  validateOnce(params, validateDrydenParams);
  assertFinite("dt", dt);
  if (dt <= 0) throw new RangeError("dt must be positive");

  const filter = drydenConstants(params);
  const stepsPerUpdate = stepsPerUpdateFor(params, dt);
  const steps = state.stepsSinceUpdate + 1;
  if (steps < stepsPerUpdate) {
    return {
      state: { ...state, stepsSinceUpdate: steps },
      wind: state.lastWind,
    };
  }

  // Five Gaussians per update: one for u, two for v, two for w. The sixth
  // value of the second Box–Muller triple is discarded, deterministically.
  const first = nextGaussian3(state.prng);
  const second = nextGaussian3(first.state);
  const u = filter.u.decay * state.u + filter.u.innovation * first.values[0]!;
  const v = advanceSecondOrder(state.v, filter.v, first.values[1]!, first.values[2]!);
  const w = advanceSecondOrder(state.w, filter.w, second.values[0]!, second.values[1]!);
  const wind: Vec3 = [
    filter.u.gain * u,
    filter.v.c1 * v[0]! + filter.v.c2 * v[1]!,
    filter.w.c1 * w[0]! + filter.w.c2 * w[1]!,
  ];
  return {
    state: {
      prng: second.state, u, v, w, stepsSinceUpdate: 0, lastWind: wind,
    },
    wind,
  };
}
