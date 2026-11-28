import { describe, expect, it } from "vitest";

import { digestHotLoop, FROZEN_DISTURBED_DIGEST } from "./helpers/hotLoopTrace";

/**
 * Disturbed-path tripwire, captured at v1.0.0 before any W1 change.
 *
 * If this fails after a performance commit, the optimisation changed the
 * floating-point result. Do not update the digest; revert the optimisation.
 */
describe("disturbed hot-loop digest", () => {
  it("matches the v1.0.0 capture", () => {
    expect(digestHotLoop()).toBe(FROZEN_DISTURBED_DIGEST);
  }, 60_000);
});
