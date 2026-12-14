import { describe, expect, it } from "vitest";
import {
  AuditRecorder,
  canonicalStringify,
  fnv1a64Hex,
  verifyAuditChain,
} from "../../src/ops/engine/auditLog";
import { discordantCounts, mcnemarExactPValue, wilsonInterval } from "../../src/ops/study/stats";

describe("auditLog", () => {
  it("fnv1a64 matches the known empty-string basis", () => {
    expect(fnv1a64Hex("")).toBe("cbf29ce484222325");
    expect(fnv1a64Hex("a")).not.toBe(fnv1a64Hex("b"));
  });

  it("canonicalStringify sorts keys and quantizes numbers", () => {
    expect(canonicalStringify({ b: 1.0000004, a: [3, 2.5] })).toBe('{"a":[3,2.5],"b":1}');
  });

  it("hash chain verifies and tampering is detected", () => {
    const rec = new AuditRecorder(7, { gustMs: 10 }, "default");
    rec.record(0, "GATE_APPROVED", "preset", "APPROVED", { x: 40 });
    rec.record(1.5, "FIRED_HIGH_WIND_SPEED", "preset");
    const exp = rec.export([{ tSim: 0, source: "preset", command: { kind: "goto", target: { x: 40, y: -20, z: 20 }, speedMs: 5 } }], "deadbeef");
    expect(verifyAuditChain(exp).ok).toBe(true);

    const tampered = {
      ...exp,
      events: exp.events.map((e, i) => (i === 0 ? { ...e, tSim: 99 } : e)),
    };
    const check = verifyAuditChain(tampered);
    expect(check.ok).toBe(false);
    expect(check.firstBadSeq).toBe(0);
  });
});

describe("study stats", () => {
  it("Wilson interval edge cases", () => {
    const zero = wilsonInterval(0, 20);
    expect(zero.lo).toBe(0);
    expect(zero.hi).toBeCloseTo(3.8416 / (20 + 3.8416), 3);
    const all = wilsonInterval(20, 20);
    expect(all.hi).toBe(1);
    expect(all.lo).toBeCloseTo(1 - 3.8416 / (20 + 3.8416), 3);
    const mid = wilsonInterval(10, 20);
    expect(mid.lo).toBeGreaterThan(0.26);
    expect(mid.hi).toBeLessThan(0.74);
    expect(mid.lo).toBeLessThan(0.5);
    expect(mid.hi).toBeGreaterThan(0.5);
  });

  it("exact McNemar p-values", () => {
    expect(mcnemarExactPValue(0, 0)).toBe(1);
    expect(mcnemarExactPValue(5, 0)).toBeCloseTo(0.0625, 12);
    expect(mcnemarExactPValue(4, 1)).toBeCloseTo(0.375, 12);
    expect(mcnemarExactPValue(3, 3)).toBe(1);
  });

  it("discordant counts", () => {
    const d = discordantCounts({
      armA: [true, true, false, false],
      armB: [true, false, true, false],
    });
    expect(d).toEqual({ b: 1, c: 1, both: 1, neither: 1 });
  });
});
