/**
 * Dev-only estimator comparison report.
 *
 * For each scenario and dev seed 1-5, compare four sensing paths: truth,
 * legacy noise, complementary and ES-EKF. This is not a benchmark and uses no
 * held-out seeds. It never changes tuned gains or costs.
 */

import {
  COMPLEMENTARY_DEFAULTS,
  ESKF_DEFAULTS,
} from "../src/core/sensing/types";
import {
  defaultControllerParams,
} from "../src/core/control/controller";
import { makeHex } from "../src/core/multirotor/config";
import { rollout, type RolloutOptions } from "../src/core/tuning/cost";

const SCENARIOS = ["light", "moderate", "gusty", "strong"] as const;
const SEEDS = [1, 2, 3, 4, 5] as const;
const STEPS = 30_000;

interface Row {
  readonly scenario: string;
  readonly mode: string;
  readonly rms: number;
  readonly maxTilt: number;
  readonly jitter: number;
  readonly failures: number;
}

function optionsFor(mode: string): RolloutOptions {
  switch (mode) {
    case "truth":
      return { sensors: false };
    case "legacy":
      return { sensors: true };
    case "complementary":
      return { sensors: false, rawSensors: true, estimator: COMPLEMENTARY_DEFAULTS };
    case "eskf":
      return { sensors: false, rawSensors: true, estimator: ESKF_DEFAULTS };
    default:
      throw new Error(`unknown mode ${mode}`);
  }
}

function main(): void {
  const config = makeHex({ groundPlane: true });
  const params = defaultControllerParams(config);
  const modes = ["truth", "legacy", "complementary", "eskf"];
  const rows: Row[] = [];

  for (const scenario of SCENARIOS) {
    for (const mode of modes) {
      let rmsSum = 0;
      let tiltSum = 0;
      let jitterSum = 0;
      let failures = 0;
      for (const seed of SEEDS) {
        const metrics = rollout(
          config,
          params,
          seed,
          scenario,
          STEPS,
          null,
          optionsFor(mode),
        );
        rmsSum += metrics.rms;
        tiltSum += metrics.maxTilt;
        jitterSum += metrics.jitter;
        if (metrics.failure !== null) failures++;
      }
      rows.push({
        scenario,
        mode,
        rms: rmsSum / SEEDS.length,
        maxTilt: tiltSum / SEEDS.length,
        jitter: jitterSum / SEEDS.length,
        failures,
      });
    }
  }

  console.log("scenario      mode            rms(m)   tilt(rad)  jitter    failures");
  for (const row of rows) {
    console.log(
      `${row.scenario.padEnd(13)}${row.mode.padEnd(16)}` +
        `${row.rms.toFixed(4).padStart(7)}  ${row.maxTilt.toFixed(4).padStart(8)}  ` +
        `${row.jitter.toFixed(4).padStart(7)}  ${String(row.failures).padStart(6)}`,
    );
  }
  console.log(`\n${STEPS} steps, dev seeds 1-5. Not a benchmark.`);
}

main();
