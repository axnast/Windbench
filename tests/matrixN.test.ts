import { describe, expect, it } from "vitest";

import {
  identityN,
  matMulN,
  matVecN,
  solveN,
  symmetrizeN,
  transposeN,
} from "../src/core/math/matrixN";

describe("matrixN", () => {
  it("builds identity and leaves vectors unchanged", () => {
    const identity = identityN(3);
    const out = matVecN(identity, [1, 2, 3], 3, 3);
    expect([...out]).toEqual([1, 2, 3]);
  });

  it("multiplies matrices", () => {
    const a = new Float64Array([1, 2, 3, 4]);
    const product = matMulN(a, identityN(2), 2);
    expect([...product]).toEqual([1, 2, 3, 4]);
  });

  it("transposes", () => {
    expect([...transposeN(new Float64Array([1, 2, 3, 4]), 2)]).toEqual([1, 3, 2, 4]);
  });

  it("solves a 2x2 system", () => {
    const a = new Float64Array([2, 1, 1, 3]);
    const b = new Float64Array([1, 2]);
    const x = solveN(a, b, 2, 1);
    expect(x[0]).toBeCloseTo(0.2, 10);
    expect(x[1]).toBeCloseTo(0.6, 10);
  });

  it("rejects a singular system", () => {
    expect(() => solveN(new Float64Array([1, 2, 2, 4]), new Float64Array([1, 2]), 2, 1)).toThrow(
      RangeError,
    );
  });

  it("symmetrises", () => {
    const out = symmetrizeN(new Float64Array([1, 2, 4, 3]), 2);
    expect(out[1]).toBe(3);
    expect(out[2]).toBe(3);
  });
});
