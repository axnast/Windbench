import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  checkHeldOutGuard,
  INVALID_BASELINE_TEXT,
  isVariantValid,
  TRACKED_RECORD_PATH,
  type GuardInput,
} from "../src/core/tuning/benchmarkGuard";
import { HEADLINE_SCENARIOS } from "../src/core/tuning/protocol";

const FULL_STEPS = 120_000;

function input(overrides: Partial<GuardInput> = {}): GuardInput {
  return {
    dev: false,
    allowRerun: false,
    steps: FULL_STEPS,
    fullSteps: FULL_STEPS,
    outputLockExists: false,
    trackedRecordExists: false,
    ...overrides,
  };
}

describe("held-out benchmark guard", () => {
  it("allows dev runs even with both locks present", () => {
    expect(
      checkHeldOutGuard(
        input({ dev: true, outputLockExists: true, trackedRecordExists: true }),
      ),
    ).toEqual({ allowed: true });
  });

  it("blocks a held-out rerun when only the tracked record exists", () => {
    const result = checkHeldOutGuard(input({ trackedRecordExists: true }));
    expect(result.allowed).toBe(false);
    if (!result.allowed) {
      expect(result.reason).toBe("held-out-record-exists");
      expect(result.message).toContain(TRACKED_RECORD_PATH);
      expect(result.message).toContain("--allow-rerun");
    }
  });

  it("blocks a held-out rerun when only out/benchmark.lock exists", () => {
    const result = checkHeldOutGuard(input({ outputLockExists: true }));
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toBe("held-out-record-exists");
  });

  it("allows a held-out run when neither lock exists", () => {
    expect(checkHeldOutGuard(input())).toEqual({ allowed: true });
  });

  it("allows a held-out rerun with --allow-rerun even with both locks", () => {
    expect(
      checkHeldOutGuard(
        input({
          allowRerun: true,
          outputLockExists: true,
          trackedRecordExists: true,
        }),
      ),
    ).toEqual({ allowed: true });
  });

  it("rejects --steps without --dev even with --allow-rerun", () => {
    const result = checkHeldOutGuard(
      input({ steps: 1_000, allowRerun: true, trackedRecordExists: true }),
    );
    expect(result.allowed).toBe(false);
    if (!result.allowed) expect(result.reason).toBe("steps-dev-only");
  });

  it("allows dev runs with a shortened horizon", () => {
    expect(checkHeldOutGuard(input({ dev: true, steps: 1_000 }))).toEqual({
      allowed: true,
    });
  });

  it("validates a variant only when every rollout exists and has no failure", () => {
    expect(isVariantValid([{ failure: null }, { failure: null }])).toBe(true);
    expect(isVariantValid([{ failure: null }, { failure: "timeout" }])).toBe(false);
    expect(isVariantValid([])).toBe(false);
  });

  it("keeps the tracked record consistent with attempt 1", () => {
    const record = JSON.parse(readFileSync(TRACKED_RECORD_PATH, "utf8")) as {
      attempt: number;
      headlineScenarios: readonly string[];
      seeds: readonly number[];
      resamples: number;
    };
    expect(record.attempt).toBe(1);
    expect(record.headlineScenarios).toEqual([...HEADLINE_SCENARIOS]);
    expect(record.seeds).toEqual(
      Array.from({ length: 20 }, (_, index) => 1001 + index),
    );
    expect(record.resamples).toBe(10_000);
    expect(INVALID_BASELINE_TEXT).toBe("fails (no valid RMS)");
  });
});
