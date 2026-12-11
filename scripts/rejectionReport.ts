/**
 * Dev-only v1.2 rejection harness. Writes no artifacts, sets no thresholds and
 * never touches held-out seeds. Full protocol runs use 120,000 steps; shorter
 * runs are clearly marked as smoke runs.
 */

import { readFileSync } from "node:fs";

import type { ControllerParams } from "../src/core/control/types";
import {
  REJECTION_FEEDBACKS,
  REJECTION_STEPS,
  aggregatePaired,
  defaultGains,
  runArm,
  runPaired,
  type PairedRejectionResult,
  type RejectionArm,
  type RejectionFeedback,
} from "../src/core/evaluation/rejection";
import {
  TURBULENCE_SCENARIO_IDS,
  type TurbulenceScenarioId,
} from "../src/core/disturbance/turbulenceScenarios";
import { withGains } from "../src/core/tuning/params";

function argument(name: string, fallback: string): string {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? (process.argv[index + 1] ?? fallback) : fallback;
}

function parseSeeds(text: string): number[] {
  const seeds = text.split(",").map((value) => Number(value.trim()));
  if (seeds.length === 0 || seeds.some((seed) => !Number.isInteger(seed))) {
    throw new RangeError("--seeds must be a comma-separated list of integers");
  }
  // Protocol §2: only dev seeds may be used by this script.
  for (const seed of seeds) {
    if (seed < 1 || seed > 5) {
      throw new RangeError(`seed ${seed} is reserved; this dev script allows only 1-5`);
    }
  }
  return seeds;
}

function loadGains(which: string, base: ControllerParams): ControllerParams[] {
  if (which === "default") return [base];
  const tuned = JSON.parse(readFileSync("data/tunedGains.json", "utf8")) as {
    readonly vector: number[];
  };
  const tunedGains = withGains(base, tuned.vector);
  if (which === "tuned") return [tunedGains];
  if (which === "both") return [base, tunedGains];
  throw new RangeError("--gains must be default, tuned or both");
}

function fmt(value: number, digits = 4): string {
  return value.toFixed(digits);
}

function mean(values: readonly number[]): number {
  return values.length === 0
    ? 0
    : values.reduce((sum, value) => sum + value, 0) / values.length;
}

function main(): void {
  const seeds = parseSeeds(argument("seeds", "1,2,3,4,5"));
  const steps = Number(argument("steps", String(REJECTION_STEPS)));
  if (!Number.isInteger(steps) || steps <= 0) throw new RangeError("--steps must be positive");
  const scenarioText = argument("scenario", "all");
  const scenarios: readonly TurbulenceScenarioId[] = scenarioText === "all"
    ? TURBULENCE_SCENARIO_IDS
    : [scenarioText as TurbulenceScenarioId];
  for (const scenario of scenarios) {
    if (!TURBULENCE_SCENARIO_IDS.includes(scenario)) {
      throw new RangeError(`unknown scenario ${scenario}`);
    }
  }
  const feedbackText = argument("feedback", "all");
  const feedbacks: readonly RejectionFeedback[] = feedbackText === "all"
    ? REJECTION_FEEDBACKS
    : [feedbackText as RejectionFeedback];
  for (const feedback of feedbacks) {
    if (!REJECTION_FEEDBACKS.includes(feedback)) {
      throw new RangeError(`unknown feedback mode ${feedback}`);
    }
  }
  const turbulence = argument("turbulence", "both");
  if (turbulence !== "on" && turbulence !== "off" && turbulence !== "both") {
    throw new RangeError("--turbulence must be on, off or both");
  }
  const arm = argument("arm", "off") as RejectionArm;
  if (arm !== "off" && arm !== "dob") {
    throw new RangeError("--arm must be off or dob (INDI is M5)");
  }
  const gainsSets = loadGains(argument("gains", "default"), defaultGains());

  if (steps !== REJECTION_STEPS) {
    console.log(`NOTE: ${steps} steps is a DEV SMOKE run; the protocol fixes ${REJECTION_STEPS}.`);
  }
  console.log(
    `arm ${arm.padEnd(4)} gains    scenario        feedback        seeds      rms_on  rms_off   ratio  fail  activity  jitter   tilt   estErr`,
  );
  const pairs: PairedRejectionResult[] = [];

  for (const [gainsIndex, gains] of gainsSets.entries()) {
    const gainLabel = gainsSets.length === 1
      ? argument("gains", "default")
      : gainsIndex === 0
        ? "default"
        : "tuned";
    for (const scenario of scenarios) {
      for (const feedback of feedbacks) {
        const rows: PairedRejectionResult[] = [];
        let unavailable: string | null = null;
        for (const seed of seeds) {
          const options = { scenario, seed, gains, feedback, arm };
          try {
            if (turbulence === "both") {
              const pair = runPaired(options);
              pairs.push(pair);
              rows.push(pair);
            } else {
              const metrics = runArm({ ...options, turbulence: turbulence === "on" });
              rows.push({ on: metrics, off: metrics, ratio: Number.NaN });
            }
          } catch (error) {
            unavailable ??= error instanceof Error ? error.message : String(error);
          }
        }
        if (rows.length === 0) {
          console.log(
            `${arm.padEnd(6)}${gainLabel.padEnd(8)}${scenario.padEnd(16)}` +
              `${feedback.padEnd(16)}UNAVAILABLE: ${unavailable ?? "unknown error"}`,
          );
          continue;
        }
        // A1 is a per-seed rule: report failures summed over all seeds (and
        // both paired arms) rather than only the final seed's count.
        const failureCount = rows.reduce(
          (sum, row) => sum + row.on.failures + (turbulence === "both" ? row.off.failures : 0),
          0,
        );
        const rmsOn = mean(rows.map((row) => row.on.rms3d));
        const rmsOff = mean(rows.map((row) => row.off.rms3d));
        const ratio = turbulence === "both"
          ? aggregatePaired(rows).meanRatio
          : Number.NaN;
        const activity = mean(rows.map((row) => row.on.actuatorActivity));
        const jitter = mean(rows.map((row) => row.on.jitter));
        const tilt = mean(rows.map((row) => row.on.maxTilt));
        const estimateValues = rows
          .map((row) => row.on.disturbanceEstimateRms)
          .filter((value): value is number => value !== null);
        const estimate = estimateValues.length === 0 ? null : mean(estimateValues);
        console.log(
          `${arm.padEnd(6)}${gainLabel.padEnd(8)}${scenario.padEnd(16)}${feedback.padEnd(16)}` +
            `${String(rows.length).padStart(5)}      ${fmt(rmsOn)}   ` +
            `${turbulence === "both" ? fmt(rmsOff) : "    -"}  ` +
            `${Number.isNaN(ratio) ? "    -" : fmt(ratio)}  ` +
            `${String(failureCount).padStart(4)}   ${fmt(activity, 5)}  ` +
            `${fmt(jitter, 5)}  ${fmt(tilt, 3)}  ` +
            `${estimate === null ? "    -" : fmt(estimate)}`,
        );
      }
    }
  }

  if (turbulence === "both" && pairs.length > 0) {
    const aggregate = aggregatePaired(pairs);
    console.log(
      `\npaired aggregate: mean ratio ${fmt(aggregate.meanRatio)}, ` +
        `improving seeds ${aggregate.improvingSeeds}/${aggregate.seeds}`,
    );
  }
  console.log("\nNo thresholds were set or changed by this report. Held-out seeds were not run.");
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
