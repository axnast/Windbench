/**
 * Slow determinism suite for the ops runtime (protocol §6.2): the same seed
 * and command script must reproduce an identical sampled-state hash; a
 * different seed must diverge. Runs a storm mission (gust ramp at t=20 s)
 * headlessly through the real runtime. Not part of the fast suite.
 */
import { describe, expect, it } from "vitest";
import { OpsRuntime } from "../../src/ops/engine/opsRuntime";
import { defaultSiteAirspace } from "../../src/ops/types/airspace";

function fnv1a64(text: string): string {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  for (let i = 0; i < text.length; i++) {
    hash ^= BigInt(text.charCodeAt(i));
    hash = (hash * prime) & 0xffffffffffffffffn;
  }
  return hash.toString(16).padStart(16, "0");
}

/** Storm mission: goto, then wind ramps 0 -> gustMs toward SW over 5 s at t=20, held. */
function runStorm(seed: number, gustMs: number, maxSec: number): { hash: string; samples: number; finalState: string } {
  const rt = new OpsRuntime(defaultSiteAirspace(), { seed });
  rt.submit({ kind: "goto", target: { x: 40, y: -20, z: 20 }, speedMs: 5 });
  const parts: string[] = [];
  const maxSteps = Math.floor(maxSec / rt.adapter.dt);
  let leftDock = false;
  for (let step = 0; step < maxSteps; step++) {
    const t = rt.currentSnapshot.simTimeSec;
    if (t >= 20) {
      const ramp = Math.min(1, (t - 20) / 5);
      rt.injectWindOverride({ speedMs: gustMs * ramp, directionDeg: 225, turbulence: 1.5 });
    }
    const s = rt.tick();
    if (step % 100 === 0) {
      parts.push(
        [s.positionEnu.x, s.positionEnu.y, s.positionEnu.z, s.socPct]
          .map((v) => v.toFixed(6))
          .join(","),
        rt.state,
      );
    }
    if (rt.state !== "DOCKED") leftDock = true;
    if (leftDock && (rt.state === "DOCKED" || rt.state === "LANDED_SAFE_POINT")) break;
  }
  parts.push(...rt.log.map((e) => e.type));
  return { hash: fnv1a64(parts.join("|")), samples: parts.length, finalState: rt.state };
}

describe("ops storm determinism (slow)", () => {
  it("same seed reproduces the identical hash; different seed diverges", () => {
    const a = runStorm(3001, 13.5, 200);
    const b = runStorm(3001, 13.5, 200);
    expect(a.hash).toBe(b.hash);
    expect(a.samples).toBeGreaterThan(100);
    const c = runStorm(3002, 13.5, 200);
    expect(c.hash).not.toBe(a.hash);
  }, 600_000);
});
