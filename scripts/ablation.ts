/**
 * Exploratory gain attribution on DEV seeds 1-5 only. Post-hoc: it never
 * changes the committed gains and cannot be used to re-select a candidate
 * after the held-out run. A = defaults with only tuned position kp/ki;
 * B = defaults with all tuned position gains and tuned integralSeparation;
 * C = the committed full tuned vector. Ratios are against the M5 default on
 * the same dev seeds. No held-out seeds are touched.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Worker } from "node:worker_threads";

import { defaultControllerParams } from "../src/core/control/controller";
import type { ControllerParams } from "../src/core/control/types";
import { makeHex } from "../src/core/multirotor/config";
import type { PlantOverride } from "../src/core/simulation/loop";
import {
  DEV_SEEDS,
  type CostKey,
  type RolloutMetrics,
  type RolloutOptions,
} from "../src/core/tuning/cost";
import { withGains } from "../src/core/tuning/params";
import { geometricMeanRatio } from "../src/core/tuning/stats";

const WORKERS = 8;
const RESAMPLES = 10_000;
const BOOTSTRAP_SEED = 424_244;
const GUST_KEYS = ["light", "moderate", "gusty", "strong"] as const;
const KEYS = [...GUST_KEYS, "constant5", "mass20", "step"] as const satisfies readonly CostKey[];

const config = makeHex({ groundPlane: true });
const base = defaultControllerParams(config);
const tuned = withGains(
  base,
  (JSON.parse(readFileSync("data/tunedGains.json", "utf8")) as { vector: readonly number[] })
    .vector,
);

/** A: position kp and ki only; every other field is exactly the default. */
const positionPidOnly: ControllerParams = {
  ...base,
  position: {
    ...base.position,
    gains: {
      ...base.position.gains,
      kp: tuned.position.gains.kp,
      ki: tuned.position.gains.ki,
    },
  },
};

/** B: all tuned position gains and the tuned separation; inner loops default. */
const positionLoopOnly: ControllerParams = {
  ...base,
  position: {
    ...base.position,
    gains: { ...tuned.position.gains },
    integralSeparation: tuned.position.integralSeparation,
  },
};

const VARIANTS = [
  { id: "default", label: "M5 default", params: base },
  { id: "A", label: "A: kp+ki only", params: positionPidOnly },
  { id: "B", label: "B: position loop", params: positionLoopOnly },
  { id: "C", label: "C: full tuned", params: tuned },
] as const;

const MISMATCHES = [
  { label: "mass +10%", override: { massScale: 1.1 } },
  { label: "mass -10%", override: { massScale: 0.9 } },
  { label: "kT -10%", override: { kTScale: 0.9 } },
  { label: "kT +10%", override: { kTScale: 1.1 } },
  { label: "tau +30%", override: { tauScale: 1.3 } },
] as const;

interface Job {
  readonly id: number;
  readonly group: string;
  readonly label: string;
  readonly key: CostKey;
  readonly seed: number;
  readonly params: ControllerParams;
  readonly options: RolloutOptions;
  readonly override: PlantOverride | null;
}

const jobs: Job[] = [];
let nextId = 0;
for (const variant of VARIANTS) {
  for (const key of KEYS) {
    for (const seed of DEV_SEEDS) {
      jobs.push({
        id: nextId++,
        group: "main",
        label: variant.label,
        key,
        seed,
        params: variant.params,
        options: {},
        override: null,
      });
    }
  }
}
for (const mismatch of MISMATCHES) {
  for (const variant of [VARIANTS[0]!, VARIANTS[3]!]) {
    for (const seed of DEV_SEEDS) {
      jobs.push({
        id: nextId++,
        group: mismatch.label,
        label: variant.label,
        key: "step",
        seed,
        params: variant.params,
        options: {},
        override: mismatch.override,
      });
    }
  }
}

const results = new Map<number, RolloutMetrics>();
const total = jobs.length;
let done = 0;
console.log(`running ${total} dev-seed ablation rollouts on ${WORKERS} workers ...`);

await new Promise<void>((resolve, reject) => {
  const queue = [...jobs];
  let active = 0;
  const dispatch = (): void => {
    while (active < WORKERS && queue.length > 0) {
      const job = queue.shift()!;
      active++;
      const worker = new Worker(new URL("./lib/tsxWorkerBootstrap.mjs", import.meta.url), {
        workerData: {
          ...job,
          workerModule: new URL("./lib/exploreWorker.ts", import.meta.url).href,
        },
      });
      worker.on("message", (message: { id: number; metrics: RolloutMetrics }) => {
        results.set(message.id, message.metrics);
        done++;
        if (done % 40 === 0 || done === total) console.log(`  ${done}/${total}`);
        void worker.terminate();
        active--;
        if (done === total) resolve();
        else dispatch();
      });
      worker.on("error", reject);
    }
  };
  dispatch();
});

function rowsFor(group: string, label: string, key: CostKey): RolloutMetrics[] {
  return jobs
    .filter((job) => job.group === group && job.label === label && job.key === key)
    .map((job) => results.get(job.id)!);
}

const mean = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

function rms(label: string, key: CostKey): number[] {
  return rowsFor("main", label, key).map((row) => row.rms);
}

const baselineRms = GUST_KEYS.map((key) => rms("M5 default", key));
console.log("\n## Exploratory gain attribution (dev seeds 1-5, full 120 s)");
console.log(
  "Post-hoc, not pre-registered; no candidate was selected from it. A = default + tuned position kp/ki only; " +
    "B = default + all tuned position gains and separation; C = committed full tuned vector.",
);
console.log("\n| variant | four-gust ratio vs default | ratio CI | constant5 RMS | mass20 RMS | step overshoot | step settling | step jitter | peak motor rate |");
console.log("|---|---:|---:|---:|---:|---:|---:|---:|---:|");
for (const variant of VARIANTS) {
  const headline = geometricMeanRatio(
    GUST_KEYS.map((key) => rms(variant.label, key)),
    baselineRms,
    RESAMPLES,
    BOOTSTRAP_SEED,
  );
  const step = rowsFor("main", variant.label, "step");
  console.log(
    `| ${variant.label} | ${headline.ratio.toFixed(4)} | ` +
      `[${headline.ci[0].toFixed(4)}, ${headline.ci[1].toFixed(4)}] | ` +
      `${mean(rms(variant.label, "constant5")).toFixed(3)} | ` +
      `${mean(rms(variant.label, "mass20")).toFixed(3)} | ` +
      `${mean(step.map((row) => row.overshoot)).toFixed(4)} | ` +
      `${mean(step.map((row) => row.settling)).toFixed(2)} | ` +
      `${mean(step.map((row) => row.jitter)).toFixed(3)} | ` +
      `${Math.max(...step.map((row) => row.peakMotorRate)).toFixed(0)} |`,
  );
}

console.log("\n## Exploratory step mismatch (dev seeds 1-5, like-for-like, post-hoc)");
console.log(
  "Same step scenario and plant overrides for default and tuned; labelled exploratory because held-out seeds are spent.",
);
console.log("\n| mismatch | default step RMS | / nominal | tuned step RMS | / nominal |");
console.log("|---|---:|---:|---:|---:|");
const nominalDefault = mean(rms("M5 default", "step"));
const nominalTuned = mean(rms("C: full tuned", "step"));
for (const mismatch of MISMATCHES) {
  const def = mean(rowsFor(mismatch.label, "M5 default", "step").map((row) => row.rms));
  const tun = mean(rowsFor(mismatch.label, "C: full tuned", "step").map((row) => row.rms));
  console.log(
    `| ${mismatch.label} | ${def.toFixed(4)} | ${(def / nominalDefault).toFixed(3)}x | ` +
      `${tun.toFixed(4)} | ${(tun / nominalTuned).toFixed(3)}x |`,
  );
}

mkdirSync("out", { recursive: true });
const csv = [
  "group,variant,scenario,seed,rms_m,overshoot_m,settling_s,jitter,peak_motor_rate,failure",
];
for (const job of jobs) {
  const row = results.get(job.id)!;
  csv.push(
    [
      job.group, job.label, job.key, job.seed, row.rms.toFixed(6),
      row.overshoot.toFixed(6), row.settling.toFixed(4), row.jitter.toFixed(6),
      row.peakMotorRate.toFixed(2), row.failure ?? "",
    ].join(","),
  );
}
writeFileSync("out/ablation.csv", `${csv.join("\n")}\n`);
console.log("\nwrote out/ablation.csv");
