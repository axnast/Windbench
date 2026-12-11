import { describe, expect, it } from "vitest";

import { defaultResultPath, safeAirframeName } from "../scripts/lib/airframeCli";
import { assertCostHorizon, assertRunMode } from "../scripts/lib/runMode";

describe("autotune result path", () => {
  it("keeps the committed hex gains for the default airframe", () => {
    expect(defaultResultPath(null)).toBe("data/tunedGains.json");
  });

  it("sanitises airframe names for generated file names", () => {
    expect(safeAirframeName("example-quad")).toBe("example-quad");
    expect(safeAirframeName("../../evil name")).toBe("______evil_name");
  });

  it("gives a custom airframe its own file so the hex gains cannot be overwritten", () => {
    expect(defaultResultPath("example-quad")).toBe(
      "out/autotune_example-quad-gains.json",
    );
    const hostile = defaultResultPath("../../evil name");
    expect(hostile.startsWith("out/autotune_")).toBe(true);
    expect(hostile.endsWith("-gains.json")).toBe(true);
    // The sanitised name cannot escape out/.
    expect(hostile.split("/")).toHaveLength(2);
  });
});

describe("autotune run mode", () => {
  it("refuses to reset an existing checkpoint without --force", () => {
    expect(() => assertRunMode("start", "out/cp.json", true, false))
      .toThrow(/already exists/);
    expect(() => assertRunMode("start", "out/cp.json", true, true)).not.toThrow();
    expect(() => assertRunMode("start", "out/cp.json", false, false)).not.toThrow();
  });

  it("refuses to resume without a checkpoint", () => {
    expect(() => assertRunMode("resume", "out/cp.json", false, false))
      .toThrow(/does not exist/);
    expect(() => assertRunMode("resume", "out/cp.json", true, false)).not.toThrow();
  });

  it("refuses to resume with a different cost horizon", () => {
    expect(() => assertCostHorizon(undefined, 120_000)).not.toThrow();
    expect(() => assertCostHorizon(120_000, 120_000)).not.toThrow();
    expect(() => assertCostHorizon(2_000, 120_000)).toThrow(/--steps 2000/);
  });
});
