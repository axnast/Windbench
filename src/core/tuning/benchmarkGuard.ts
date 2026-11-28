/**
 * Pure, DOM-free and I/O-free checks for the held-out benchmark guard.
 * The script supplies the existence flags; this module decides the policy.
 */

export const TRACKED_RECORD_PATH = "docs/results/benchmark-heldout.lock.json";
export const OUTPUT_LOCK_PATH = "out/benchmark.lock";
export const INVALID_BASELINE_TEXT = "fails (no valid RMS)";

export type GuardRejection = "steps-dev-only" | "held-out-record-exists";

export interface GuardInput {
  readonly dev: boolean;
  readonly allowRerun: boolean;
  readonly steps: number;
  readonly fullSteps: number;
  readonly outputLockExists: boolean;
  readonly trackedRecordExists: boolean;
}

export type GuardResult =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly reason: GuardRejection;
      readonly message: string;
    };

/**
 * Dev runs are always allowed, including short `--steps` runs. Held-out runs
 * must use the full horizon and are refused when either lock exists, unless
 * `--allow-rerun` is explicit.
 */
export function checkHeldOutGuard(input: GuardInput): GuardResult {
  if (!input.dev && input.steps !== input.fullSteps) {
    return {
      allowed: false,
      reason: "steps-dev-only",
      message: "--steps is dev-only; held-out runs must use the full 120 s horizon",
    };
  }
  if (input.dev) return { allowed: true };
  if (!input.allowRerun && (input.outputLockExists || input.trackedRecordExists)) {
    const which = input.trackedRecordExists
      ? input.outputLockExists
        ? `${TRACKED_RECORD_PATH} and ${OUTPUT_LOCK_PATH}`
        : TRACKED_RECORD_PATH
      : OUTPUT_LOCK_PATH;
    return {
      allowed: false,
      reason: "held-out-record-exists",
      message: `${which} exists: refusing to run held-out seeds again without --allow-rerun`,
    };
  }
  return { allowed: true };
}

/** True only when every supplied rollout exists and has no hard failure. */
export function isVariantValid(
  rows: readonly { readonly failure: string | null }[],
): boolean {
  return rows.length > 0 && rows.every((row) => row.failure === null);
}
