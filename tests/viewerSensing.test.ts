import { describe, expect, it } from "vitest";

import { defaultControllerParams } from "../src/core/control/controller";
import { makeHex } from "../src/core/multirotor/config";
import { ringToArray } from "../src/viewer/sim/ringBuffer";
import {
  buildDisturbanceParams,
  buildViewerPlant,
  DEFAULT_VIEWER_DISTURBANCE,
  estimatorParamsFor,
} from "../src/viewer/sim/disturbanceConfig";
import { createSimulation, stepOnce } from "../src/viewer/sim/runner";
import { MISSIONS } from "../src/viewer/sim/mission";

const config = makeHex();
const gains = defaultControllerParams(config);

function settings(mode: "off" | "legacy" | "raw", estimator: "complementary" | "eskf" = "complementary") {
  return { ...DEFAULT_VIEWER_DISTURBANCE, sensing: { mode, estimator } };
}

describe("viewer sensing", () => {
  it("defaults to off", () => {
    expect(DEFAULT_VIEWER_DISTURBANCE.sensing).toEqual({ mode: "off", estimator: "complementary" });
  });

  it("off maps to no sensor model", () => {
    const p = buildDisturbanceParams(settings("off"));
    expect(p.sensors.enabled).toBe(false);
    expect(p.rawSensors).toBeUndefined();
  });

  it("legacy maps to sensor noise", () => {
    const p = buildDisturbanceParams(settings("legacy"));
    expect(p.sensors.enabled).toBe(true);
    expect(p.rawSensors).toBeUndefined();
  });

  it("raw maps to raw sensors and disables legacy noise", () => {
    const p = buildDisturbanceParams(settings("raw"));
    expect(p.sensors.enabled).toBe(false);
    expect(p.rawSensors?.enabled).toBe(true);
  });

  it("raw plant carries the selected estimator", () => {
    expect(buildViewerPlant(config, gains, settings("raw", "complementary")).estimator?.kind).toBe("complementary");
    expect(buildViewerPlant(config, gains, settings("raw", "eskf")).estimator?.kind).toBe("eskf");
  });

  it("off and legacy plants have no estimator", () => {
    expect(estimatorParamsFor(settings("off"))).toBeNull();
    expect(estimatorParamsFor(settings("legacy"))).toBeNull();
  });

  it("estimator defaults come from core", () => {
    const p = estimatorParamsFor(settings("raw"))!;
    expect(p.kind).toBe("complementary");
    expect("accelKp" in p && p.accelKp).toBe(0.3);
  });

  it("runs a raw complementary flight without NaN", () => {
    const plant = buildViewerPlant(config, gains, settings("raw"));
    let state = createSimulation(plant, MISSIONS.hover, undefined, buildDisturbanceParams(settings("raw")));
    for (let step = 0; step < 200; step++) state = stepOnce(state, plant);
    expect(state.estimator).not.toBeNull();
    expect(state.estimatedMeasurement).not.toBeNull();
    expect(state.multirotor.body.position.every(Number.isFinite)).toBe(true);
    const sample = ringToArray(state.telemetry).at(-1)!;
    expect(sample.estimatedPosition).not.toBeNull();
    expect(sample.bodyRates.length).toBe(3);
    expect(sample.sensingMode).toBe("raw");
  });

  it("reset clears estimator state", () => {
    const plant = buildViewerPlant(config, gains, settings("raw"));
    let state = createSimulation(plant, MISSIONS.hover, undefined, buildDisturbanceParams(settings("raw")));
    state = stepOnce(state, plant);
    expect(state.estimator).not.toBeNull();
    const fresh = createSimulation(plant, MISSIONS.hover, undefined, buildDisturbanceParams(settings("raw")));
    expect(fresh.estimator).toBeNull();
  });

  it("telemetry exposes null estimates in off mode", () => {
    const plant = buildViewerPlant(config, gains, settings("off"));
    let state = createSimulation(plant, MISSIONS.hover, undefined, buildDisturbanceParams(settings("off")));
    for (let step = 0; step < 25; step++) state = stepOnce(state, plant);
    const sample = ringToArray(state.telemetry).at(-1)!;
    expect(sample.estimatedPosition).toBeNull();
    expect(sample.sensingMode).toBe("off");
  });
});
