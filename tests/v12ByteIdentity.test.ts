import { describe, expect, it } from "vitest";

import { defaultControllerParams } from "../src/core/control/controller";
import type { ControllerParams } from "../src/core/control/types";
import { makeHex } from "../src/core/multirotor/config";
import type { DisturbanceParams } from "../src/core/disturbance/types";
import {
  buildDisturbanceParams,
  DEFAULT_VIEWER_DISTURBANCE,
} from "../src/viewer/sim/disturbanceConfig";
import {
  digestHotLoop,
  FROZEN_DISTURBED_DIGEST,
  hotLoopParams,
} from "./helpers/hotLoopTrace";
import {
  digestM3Samples,
  FROZEN_M3_DIGEST,
  runLegacyTrace,
  runRunnerTrace,
} from "./helpers/legacyTrace";

/**
 * M0 gate for v1.2. The digests were captured at v1.0.0 and must never be
 * regenerated: if a v1.2 change moves them, the change is the bug.
 *
 * The second half of the file passes the future v1.2 fields explicitly set to
 * `undefined`. Those fields do not exist in the type system yet, so they are
 * attached with `Object.assign`; when M1/M2 add them for real, this test must
 * keep passing without its literals being touched.
 */

const M3_DIGEST =
  "8ed20e2ed39d155e248b688c3e70a1e4a5f440640c498bd5a5908ca791d9444b";
const DISTURBED_DIGEST =
  "bfdd95ea4b92040d7394dc6b21da1ffbd2fc8995e824d7dd57c874fc02accd9f";

/** A fresh copy of all-off disturbance params with `wind.turbulence` absent. */
function v12OffDisturbanceParams(): DisturbanceParams {
  const allOff = buildDisturbanceParams(DEFAULT_VIEWER_DISTURBANCE);
  return {
    ...allOff,
    wind: Object.assign({ ...allOff.wind }, { turbulence: undefined }),
  } as DisturbanceParams;
}

/** The disturbed trace with `wind.turbulence` explicitly undefined. */
function v12OffHotLoopParams(): DisturbanceParams {
  const base = hotLoopParams();
  return {
    ...base,
    wind: Object.assign({ ...base.wind }, { turbulence: undefined }),
  } as DisturbanceParams;
}

/** Default gains with the future `observer` and `indi` fields explicitly off. */
function v12OffControllerParams(): ControllerParams {
  const config = makeHex({ groundPlane: true });
  return Object.assign(defaultControllerParams(config), {
    observer: undefined,
    indi: undefined,
  }) as ControllerParams;
}

describe("v1.2 byte-identity gate", () => {
  it("pins the frozen digest literals themselves", () => {
    expect(FROZEN_M3_DIGEST).toBe(M3_DIGEST);
    expect(FROZEN_DISTURBED_DIGEST).toBe(DISTURBED_DIGEST);
  });

  it("reproduces both v1.1 digests through the unchanged paths", () => {
    expect(digestM3Samples(runLegacyTrace())).toBe(M3_DIGEST);
    expect(digestHotLoop()).toBe(DISTURBED_DIGEST);
  }, 60_000);

  it("keeps the M3 digest with future v1.2 fields explicitly disabled", () => {
    const { samples, state } = runRunnerTrace(v12OffDisturbanceParams());
    expect(digestM3Samples(samples)).toBe(M3_DIGEST);
    expect(samples).toEqual(runLegacyTrace());
    expect(state.disturbance).toBe(null);
    expect(state.diagnostics).toBe(null);
  }, 60_000);

  it("keeps the disturbed-path digest with future v1.2 fields explicitly disabled", () => {
    expect(digestHotLoop(v12OffHotLoopParams(), v12OffControllerParams()))
      .toBe(DISTURBED_DIGEST);
  }, 60_000);
});
