import { describe, expect, it } from "vitest";

import { defaultControllerParams } from "../src/core/control/controller";
import { makeHex } from "../src/core/multirotor/config";
import {
  DEFAULT_VIEWER_DISTURBANCE,
} from "../src/viewer/sim/disturbanceConfig";
import {
  clampViewerUrlState,
  parseViewerUrlState,
  serializeViewerUrlState,
  type ViewerUrlStateV1,
} from "../src/viewer/state/urlState";

function base(): ViewerUrlStateV1 {
  return {
    v: 1,
    mission: "hover",
    speed: 1,
    setpoint: { position: [0, 0, 5], yaw: 0 },
    preset: "m3-default",
    gains: defaultControllerParams(makeHex()),
    disturbance: DEFAULT_VIEWER_DISTURBANCE,
    view: { follow: false, axes: true, trailCapacity: 600 },
  };
}

function roundTrip(state: ViewerUrlStateV1): ViewerUrlStateV1 | null {
  const encoded = serializeViewerUrlState(state);
  if (encoded === null) return null;
  return parseViewerUrlState(`#s=${encoded}`);
}

describe("viewer URL state", () => {
  it("round-trips the default state", () => {
    expect(roundTrip(base())).toEqual(base());
  });

  it("round-trips custom configuration", () => {
    const state: ViewerUrlStateV1 = {
      ...base(),
      mission: "step",
      speed: 2,
      setpoint: { position: [1, -2, 6], yaw: 0.5 },
      preset: "custom",
      disturbance: {
        ...DEFAULT_VIEWER_DISTURBANCE,
        scenario: "gusty",
        seed: 7,
        sensing: { mode: "raw", estimator: "eskf" },
        battery: true,
        pack: "stress",
      },
      view: { follow: true, axes: false, trailCapacity: 1200 },
    };
    expect(roundTrip(state)).toEqual(state);
  });

  it("uses only base64url characters and no padding", () => {
    const encoded = serializeViewerUrlState(base())!;
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(encoded).not.toContain("=");
  });

  it("returns null for invalid base64", () => {
    expect(parseViewerUrlState("#s=%%%")).toBeNull();
  });

  it("returns null for invalid JSON", () => {
    expect(parseViewerUrlState(`#s=${Buffer.from("not json").toString("base64url")}`)).toBeNull();
  });

  it("returns null for a missing version", () => {
    const encoded = Buffer.from(JSON.stringify({ ...base(), v: undefined })).toString("base64url");
    expect(parseViewerUrlState(`#s=${encoded}`)).toBeNull();
  });

  it("returns null for an unknown version", () => {
    const encoded = Buffer.from(JSON.stringify({ ...base(), v: 2 })).toString("base64url");
    expect(parseViewerUrlState(`#s=${encoded}`)).toBeNull();
  });

  it("rejects NaN gains", () => {
    const state = { ...base(), gains: { ...base().gains, mass: Number.NaN } };
    expect(serializeViewerUrlState(state)).not.toBeNull();
    expect(roundTrip(state)).toBeNull();
  });

  it("rejects an unknown scenario by falling back", () => {
    const state = {
      ...base(),
      disturbance: {
        ...base().disturbance,
        scenario: "hurricane" as ViewerUrlStateV1["disturbance"]["scenario"],
      },
    };
    expect(roundTrip(state)!.disturbance.scenario).toBe("calm");
  });

  it("falls back to manual for an unknown mission", () => {
    const state = { ...base(), mission: "orbit" as ViewerUrlStateV1["mission"] };
    expect(roundTrip(state)!.mission).toBeNull();
  });

  it("falls back to custom for an unknown preset", () => {
    const state = { ...base(), preset: "best-ever" as ViewerUrlStateV1["preset"] };
    expect(roundTrip(state)!.preset).toBe("custom");
  });

  it("clamps speed", () => {
    const state = { ...base(), speed: 999 };
    expect(roundTrip(state)!.speed).toBe(4);
  });

  it("clamps trail capacity", () => {
    const state = { ...base(), view: { ...base().view, trailCapacity: 999 } };
    expect(roundTrip(state)!.view.trailCapacity).toBe(600);
  });

  it("clamps state of charge", () => {
    const state = { ...base(), disturbance: { ...base().disturbance, stateOfCharge: 2 } };
    expect(roundTrip(state)!.disturbance.stateOfCharge).toBe(1);
  });

  it("wraps yaw", () => {
    const state = {
      ...base(),
      setpoint: { position: [0, 0, 5] as [number, number, number], yaw: 10 },
    };
    const yaw = roundTrip(state)!.setpoint.yaw;
    expect(yaw).toBeGreaterThanOrEqual(-Math.PI);
    expect(yaw).toBeLessThanOrEqual(Math.PI);
  });

  it("clamps the setpoint to the shared interactive envelope", () => {
    const result = roundTrip({
      ...base(),
      setpoint: { position: [1000, -1000, 100], yaw: 0 },
    });
    expect(result!.setpoint.position).toEqual([25, -25, 10]);
  });

  it("ignores unknown fields", () => {
    const state = { ...base(), extra: "ignored" } as ViewerUrlStateV1;
    expect(roundTrip(state)).toEqual(base());
  });

  it("stays under the length limit", () => {
    expect(serializeViewerUrlState(base())!.length).toBeLessThan(4096);
  });

  it("contains no telemetry fields", () => {
    const encoded = serializeViewerUrlState(base())!;
    const json = Buffer.from(encoded, "base64url").toString("utf8");
    expect(json).not.toContain("telemetry");
    expect(json).not.toContain('"trail"');
    expect(json).not.toContain('"stepCount"');
  });

  it("rejects malformed gains instead of trusting the JSON", () => {
    for (const gains of [
      5,
      {},
      { ...base().gains, position: null },
      { ...base().gains, rate: { ...base().gains.rate, gains: { kp: 1e308, ki: 0.5, kd: 0.02 } } },
      { ...base().gains, mass: Number.NaN },
    ]) {
      expect(clampViewerUrlState({ ...base(), gains })).toBeNull();
    }
  });

  it("does not walk the prototype chain for a mission", () => {
    const result = roundTrip({ ...base(), mission: "__proto__" as never });
    expect(result).not.toBeNull();
    expect(result!.mission).toBeNull();
  });

  it("falls back for a non-finite seed or state of charge", () => {
    const result = roundTrip({
      ...base(),
      disturbance: { ...base().disturbance, seed: Number.NaN, stateOfCharge: Number.NaN },
    });
    expect(result).not.toBeNull();
    expect(result!.disturbance.seed).toBe(DEFAULT_VIEWER_DISTURBANCE.seed);
    expect(result!.disturbance.stateOfCharge).toBe(1);
  });

  it("rejects a setpoint position that is not three numbers", () => {
    expect(roundTrip({ ...base(), setpoint: { position: [0, 5] as never, yaw: 0 } })).toBeNull();
  });

  it("drops an uninstallable payload", () => {
    const result = roundTrip({
      ...base(),
      disturbance: { ...base().disturbance, payload: { mass: 0, position: [0, 0, 0] } },
    });
    expect(result).not.toBeNull();
    expect(result!.disturbance.payload).toBeNull();
  });

  it("accepts a disturbance object with missing optional fields", () => {
    const result = clampViewerUrlState({ ...base(), disturbance: {}, view: {} });
    expect(result).not.toBeNull();
    expect(result!.disturbance.seed).toBe(DEFAULT_VIEWER_DISTURBANCE.seed);
    expect(result!.disturbance.stateOfCharge).toBe(1);
    expect(result!.view.trailCapacity).toBe(600);
  });

  it("returns null instead of throwing for non-object input", () => {
    expect(clampViewerUrlState(null)).toBeNull();
    expect(clampViewerUrlState("nope")).toBeNull();
    expect(clampViewerUrlState({ ...base(), setpoint: null })).toBeNull();
  });

  it("rejects an over-long hash before decoding", () => {
    expect(parseViewerUrlState(`#s=${"A".repeat(5000)}`)).toBeNull();
  });
});
