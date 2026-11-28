import { describe, expect, it } from "vitest";

import {
  defaultControllerParams,
  initialControllerState,
} from "../src/core/control/controller";
import { disturbanceParamsFor } from "../src/core/disturbance/scenario";
import {
  createDisturbanceState,
  isDisturbanceActive,
} from "../src/core/disturbance/step";
import {
  deriveDisturbanceSeeds,
  RAW_BARO_SEED_OFFSET,
  RAW_GPS_SEED_OFFSET,
  RAW_IMU_SEED_OFFSET,
  RAW_MAG_SEED_OFFSET,
  SENSOR_SEED_OFFSET,
  WIND_SEED_OFFSET,
} from "../src/core/disturbance/seeds";
import { makeHex } from "../src/core/multirotor/config";
import { DEFAULT_RAW_SENSOR_PARAMS } from "../src/core/sensing/types";
import { simulateStep } from "../src/core/simulation/loop";

function coreState(params: ReturnType<typeof disturbanceParamsFor>) {
  const config = makeHex();
  const hover = Math.sqrt(
    (config.mass * 9.81) / (config.motors.length * config.motors[0]!.kT),
  );
  return {
    config,
    plant: { config, params: defaultControllerParams(config) },
    state: {
      multirotor: {
        body: {
          position: [0, 0, 5] as [number, number, number],
          velocity: [0, 0, 0] as [number, number, number],
          orientation: [1, 0, 0, 0] as [number, number, number, number],
          angularVelocity: [0, 0, 0] as [number, number, number],
        },
        motorSpeeds: config.motors.map(() => hover),
      },
      controller: initialControllerState(),
      disturbance: createDisturbanceState(params),
      disturbanceParams: params,
      diagnostics: null,
      trueConfig: config,
    },
  };
}

describe("raw sensor integration", () => {
  it("marks raw-only disturbance params as active", () => {
    const params = disturbanceParamsFor("calm", 1, {
      rawSensors: { ...DEFAULT_RAW_SENSOR_PARAMS, enabled: true },
    });
    expect(isDisturbanceActive(params)).toBe(true);
  });

  it("rejects raw and legacy sensors together", () => {
    const params = disturbanceParamsFor("calm", 1, {
      sensors: true,
      rawSensors: { ...DEFAULT_RAW_SENSOR_PARAMS, enabled: true },
    });
    expect(() => createDisturbanceState(params)).toThrow(RangeError);
  });

  it("produces a raw sample without disturbing the legacy stream", () => {
    const params = disturbanceParamsFor("moderate", 1, {
      rawSensors: { ...DEFAULT_RAW_SENSOR_PARAMS, enabled: true },
    });
    const { state, plant, config } = coreState(params);
    const result = simulateStep(state, plant, { position: [0, 0, 5], yaw: 0 }, 0.001);
    expect(result.rawSensors).not.toBeNull();
    expect(result.rawSensors!.gyro.length).toBe(3);
    expect(result.rawSensors!.accel.length).toBe(3);
    expect(Number.isFinite(result.rawSensors!.baroAltitude)).toBe(true);
    expect(result.trueConfig).toBeDefined();
    expect(config.motors.length).toBeGreaterThan(0);
  });

  it("leaves rawSensors null on the legacy path", () => {
    const params = disturbanceParamsFor("moderate", 1, { sensors: true });
    const { state, plant } = coreState(params);
    const result = simulateStep(state, plant, { position: [0, 0, 5], yaw: 0 }, 0.001);
    expect(result.rawSensors).toBeNull();
  });

  it("uses distinct PRNG offsets for every stream", () => {
    const offsets = [
      WIND_SEED_OFFSET,
      SENSOR_SEED_OFFSET,
      RAW_IMU_SEED_OFFSET,
      RAW_BARO_SEED_OFFSET,
      RAW_GPS_SEED_OFFSET,
      RAW_MAG_SEED_OFFSET,
    ];
    expect(new Set(offsets).size).toBe(offsets.length);
    const seeds = deriveDisturbanceSeeds(7);
    const values = [seeds.wind, seeds.sensors, seeds.rawImu, seeds.rawBaro, seeds.rawGps, seeds.rawMag];
    expect(new Set(values).size).toBe(values.length);
  });
});
