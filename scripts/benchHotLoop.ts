/**
 * Deterministic single-thread hot-loop benchmark.
 *
 * Usage:
 *   tsx scripts/benchHotLoop.ts [--steps 60000] [--disturbed] [--raw] [--runs 5]
 *
 * Prints one line per run plus a median. No files are written. No timing is
 * asserted anywhere: this is a measurement tool, not a CI gate.
 */

import { performance } from "node:perf_hooks";

import {
  defaultControllerParams,
  initialControllerState,
} from "../src/core/control/controller";
import type { Setpoint } from "../src/core/control/types";
import { REALISTIC_PACK } from "../src/core/disturbance/battery";
import { disturbanceParamsFor } from "../src/core/disturbance/scenario";
import { createDisturbanceState } from "../src/core/disturbance/step";
import type { DisturbanceParams } from "../src/core/disturbance/types";
import { makeHex, type MultirotorConfig } from "../src/core/multirotor/config";
import type { MultirotorState } from "../src/core/multirotor/dynamics";
import { DEFAULT_RAW_SENSOR_PARAMS } from "../src/core/sensing/types";
import { simulateStep, type CoreState } from "../src/core/simulation/loop";

const DT = 0.001;

interface Options {
  readonly steps: number;
  readonly runs: number;
  readonly disturbed: boolean;
  readonly raw: boolean;
}

function parseOptions(argv: readonly string[]): Options {
  let steps = 60_000;
  let runs = 5;
  let disturbed = false;
  let raw = false;
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--steps") steps = Number(argv[++index]);
    else if (arg === "--runs") runs = Number(argv[++index]);
    else if (arg === "--disturbed") disturbed = true;
    else if (arg === "--raw") {
      raw = true;
      disturbed = true;
    } else {
      throw new Error(`unknown option: ${arg}`);
    }
  }
  if (!Number.isInteger(steps) || steps < 1) throw new Error("steps must be a positive integer");
  if (!Number.isInteger(runs) || runs < 1) throw new Error("runs must be a positive integer");
  return { steps, runs, disturbed, raw };
}

function initialState(config: MultirotorConfig, params: DisturbanceParams | null): CoreState {
  const hover = Math.sqrt(
    (config.mass * 9.81) / (config.motors.length * config.motors[0]!.kT),
  );
  const multirotor: MultirotorState = {
    body: {
      position: [0, 0, 5],
      velocity: [0, 0, 0],
      orientation: [1, 0, 0, 0],
      angularVelocity: [0, 0, 0],
    },
    motorSpeeds: config.motors.map(() => hover),
  };
  return {
    multirotor,
    controller: initialControllerState(),
    disturbance: params === null ? null : createDisturbanceState(params),
    disturbanceParams: params,
    diagnostics: null,
    trueConfig: config,
  };
}

function runOnce(steps: number, params: DisturbanceParams | null): number {
  const config = makeHex({ groundPlane: true });
  const plant = { config, params: defaultControllerParams(config) };
  const setpoint: Setpoint = { position: [0, 0, 5], yaw: 0 };
  let state = initialState(config, params);
  const start = performance.now();
  for (let step = 0; step < steps; step++) {
    const result = simulateStep(state, plant, setpoint, DT);
    state = {
      ...state,
      multirotor: result.state,
      controller: result.controller,
      disturbance: result.disturbance,
      diagnostics: result.diagnostics,
      trueConfig: result.trueConfig,
      ...(result.measurementHistory === undefined
        ? {}
        : { measurementHistory: result.measurementHistory }),
    };
  }
  const elapsed = performance.now() - start;
  const checksum =
    state.multirotor.body.position[0] +
    state.multirotor.body.position[1] +
    state.multirotor.body.position[2];
  if (!Number.isFinite(checksum)) throw new Error("non-finite final position");
  return elapsed;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1]! + sorted[middle]!) / 2
    : sorted[middle]!;
}

function main(): void {
  const options = parseOptions(process.argv.slice(2));
  const params = options.disturbed
    ? disturbanceParamsFor("moderate", 7, {
        sensors: !options.raw,
        battery: true,
        pack: REALISTIC_PACK,
        stateOfCharge: 1,
        payload: { atTime: 10, payload: { mass: 0.15, position: [0, 0, 0] } },
        ...(options.raw
          ? { rawSensors: { ...DEFAULT_RAW_SENSOR_PARAMS, enabled: true } }
          : {}),
      })
    : null;

  // Warm-up, discarded.
  runOnce(Math.min(2000, options.steps), params);

  const times: number[] = [];
  for (let index = 0; index < options.runs; index++) {
    const elapsed = runOnce(options.steps, params);
    times.push(elapsed);
    console.log(
      `run ${index + 1}: ${elapsed.toFixed(1)} ms (${
        Math.round((options.steps / elapsed) * 1000).toLocaleString("en-US")
      } steps/s)`,
    );
  }
  const mid = median(times);
  console.log(
    `median: ${mid.toFixed(1)} ms, ${Math.round((options.steps / mid) * 1000).toLocaleString("en-US")} steps/s`,
  );
  console.log(
    `config: steps=${options.steps} runs=${options.runs} disturbed=${options.disturbed} raw=${options.raw}`,
  );
}

main();
