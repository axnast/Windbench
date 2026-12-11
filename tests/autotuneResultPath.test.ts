import { describe, expect, it } from "vitest";

import { defaultResultPath, safeAirframeName } from "../scripts/lib/airframeCli";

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
