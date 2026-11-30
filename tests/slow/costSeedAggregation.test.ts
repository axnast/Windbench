import { describe, expect, it } from "vitest";

import { defaultControllerParams } from "../../src/core/control/controller";
import { makeHex } from "../../src/core/multirotor/config";
import { createCostSuite } from "../../src/core/tuning/cost";
import { withGains } from "../../src/core/tuning/params";

/**
 * Moved out of the fast suite in v1.1 verification: this case takes ~13 s
 * under full-suite worker contention, and the fast suite exceeded 90 s.
 */
describe("M6 tuning cost seed aggregation", () => {
  it("aggregates over every supplied seed, not just the first", () => {
    const config = makeHex({ groundPlane: true });
    const base = defaultControllerParams(config);
    const suite = createCostSuite(config, base, 4_000);
    const bad = withGains(base, [
      Math.log(1), Math.log(0.2), Math.log(0.1), Math.log(3), Math.log(3),
      Math.log(0.5), Math.log(3), Math.log(0.002), Math.log(1),
    ]);
    const onlySeed1 = suite.evaluate(bad, [1]).total;
    const bothSeeds = suite.evaluate(bad, [1, 2]).total;
    expect(bothSeeds).not.toBe(onlySeed1);
    expect(suite.evaluate(base, [1, 2, 3, 4, 5]).total).toBeCloseTo(1, 12);
  }, 120_000);
});
