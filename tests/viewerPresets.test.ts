import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { defaultControllerParams } from "../src/core/control/controller";
import { makeHex } from "../src/core/multirotor/config";
import { withGains } from "../src/core/tuning/params";
import {
  CUSTOM_PRESET_ID,
  PRESETS,
  presetParams,
  type PresetId,
} from "../src/viewer/ui/presets";

const config = makeHex({ groundPlane: true });
const base = defaultControllerParams(config);
const zn = JSON.parse(readFileSync("data/znGains.json", "utf8")) as {
  ultimate: typeof base;
  reactionPI_rateOnly: typeof base;
};
const tuned = JSON.parse(readFileSync("data/tunedGains.json", "utf8")) as {
  vector: readonly number[];
};

describe("viewer gain presets", () => {
  it("offers only the four usable presets", () => {
    expect(PRESETS.map((preset) => preset.id)).toEqual([
      "m3-default",
      "zn-ultimate",
      "zn-reaction-pi-rate-only",
      "autotuned",
    ]);
    expect(PRESETS.map((preset) => preset.label)).not.toContain("ZN reaction-curve PID");
    expect(PRESETS.map((preset) => preset.label)).not.toContain("ZN reaction-curve PI");
    expect(
      PRESETS.some((preset) => (preset.id as string) === CUSTOM_PRESET_ID),
    ).toBe(false);
  });

  it("keeps the default preset bit-identical to the all-off reference", () => {
    expect(presetParams(base, "m3-default")).toEqual(defaultControllerParams(config));
  });

  it("loads the ZN presets exactly from the committed JSON", () => {
    expect(presetParams(base, "zn-ultimate")).toEqual({ ...base, ...zn.ultimate });
    expect(presetParams(base, "zn-reaction-pi-rate-only")).toEqual({
      ...base,
      ...zn.reactionPI_rateOnly,
    });
  });

  it("loads the tuned preset through the same builder as the benchmark", () => {
    const expected = withGains(base, tuned.vector);
    const actual = presetParams(base, "autotuned" satisfies PresetId);
    expect(actual).toEqual(expected);
    expect(actual.position.gains.kp).toBeCloseTo(1, 12);
    expect(actual.position.gains.ki).toBeCloseTo(0.198162, 5);
  });

  it("uses a single sentinel for slider edits", () => {
    expect(CUSTOM_PRESET_ID).toBe("custom");
  });
});
