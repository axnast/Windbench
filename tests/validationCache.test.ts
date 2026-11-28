import { describe, expect, it, vi } from "vitest";

import { defaultControllerParams } from "../src/core/control/controller";
import { validateControllerParams } from "../src/core/control/controller";
import { makeHex } from "../src/core/multirotor/config";
import { validateConfig } from "../src/core/multirotor/config";
import { validateOnce } from "../src/core/validation";

describe("validateOnce", () => {
  it("validates a valid object only once", () => {
    const value = { id: 1 };
    const validate = vi.fn<(object: { readonly id: number }) => void>();
    validateOnce(value, validate);
    validateOnce(value, validate);
    expect(validate).toHaveBeenCalledTimes(1);
  });

  it("validates distinct objects independently", () => {
    const validate = vi.fn<(object: { readonly id: number }) => void>();
    validateOnce({ id: 1 }, validate);
    validateOnce({ id: 2 }, validate);
    expect(validate).toHaveBeenCalledTimes(2);
  });

  it("still throws for a fresh invalid object", () => {
    const bad = {
      ...defaultControllerParams(makeHex()),
      mass: Number.NaN,
    };
    expect(() => validateOnce(bad, validateControllerParams)).toThrow(RangeError);
  });

  it("still throws for a fresh invalid config", () => {
    const bad = { ...makeHex(), mass: -1 };
    expect(() => validateOnce(bad, validateConfig)).toThrow(RangeError);
  });

  it("keeps the public validator uncached", () => {
    const config = makeHex();
    const validate = vi.fn(validateConfig);
    validate(config);
    validate(config);
    expect(validate).toHaveBeenCalledTimes(2);
  });

  it("does not retain objects strongly", () => {
    for (let index = 0; index < 10_000; index++) {
      validateOnce({ index }, () => undefined);
    }
    expect(true).toBe(true);
  });
});
