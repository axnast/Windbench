/**
 * Paired-study statistics (protocol §8.2): Wilson score intervals and the
 * exact McNemar test. Pure functions.
 */

/** Wilson 95% score interval for a binomial proportion. */
export function wilsonInterval(successes: number, n: number, z = 1.959964): { readonly lo: number; readonly hi: number } {
  if (n <= 0) return { lo: 0, hi: 1 };
  const p = successes / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / denom;
  const half = (z / denom) * Math.sqrt(p * (1 - p) / n + z2 / (4 * n * n));
  return {
    lo: Math.max(0, centre - half),
    hi: Math.min(1, centre + half),
  };
}

/** Binomial coefficient (small n in this study: at most 20 pairs). */
function binom(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let result = 1;
  for (let i = 0; i < k; i++) result = (result * (n - i)) / (i + 1);
  return result;
}

/**
 * Exact two-sided McNemar p-value from the discordant counts b and c:
 * under H0 the split is Binomial(b+c, 0.5); p doubles the smaller tail
 * (capped at 1).
 */
export function mcnemarExactPValue(b: number, c: number): number {
  const n = b + c;
  if (n === 0) return 1;
  const k = Math.min(b, c);
  let tail = 0;
  for (let i = 0; i <= k; i++) tail += binom(n, i) * 0.5 ** n;
  return Math.min(1, 2 * tail);
}

export interface PairedOutcome {
  /** Per-seed outcomes for the two arms (true = dock-landing success). */
  readonly armA: readonly boolean[];
  readonly armB: readonly boolean[];
}

/** Discordant counts: b = A-only successes, c = B-only successes. */
export function discordantCounts(paired: PairedOutcome): { readonly b: number; readonly c: number; readonly both: number; readonly neither: number } {
  let b = 0, c = 0, both = 0, neither = 0;
  for (let i = 0; i < paired.armA.length; i++) {
    const a = paired.armA[i]!;
    const bb = paired.armB[i]!;
    if (a && bb) both++;
    else if (a) b++;
    else if (bb) c++;
    else neither++;
  }
  return { b, c, both, neither };
}
