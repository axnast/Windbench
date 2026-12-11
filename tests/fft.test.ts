import { describe, expect, it } from "vitest";

import { magnitudeSpectrum } from "../src/core/signal/fft";

const options = {
  sampleRate: 50,
  window: "none" as const,
  detrend: false,
  padToPowerOfTwo: false,
};

function dft(samples: readonly number[]): { re: number[]; im: number[] } {
  const n = samples.length;
  const re: number[] = [];
  const im: number[] = [];
  for (let k = 0; k <= n / 2; k++) {
    let real = 0;
    let imaginary = 0;
    for (let t = 0; t < n; t++) {
      const angle = (-2 * Math.PI * k * t) / n;
      real += samples[t]! * Math.cos(angle);
      imaginary += samples[t]! * Math.sin(angle);
    }
    re.push(real);
    im.push(imaginary);
  }
  return { re, im };
}

describe("magnitudeSpectrum", () => {
  it("matches a direct 8-point DFT", () => {
    const samples = [1, 2, 3, 4, 3, 2, 1, 0];
    const spectrum = magnitudeSpectrum(samples, options);
    const direct = dft(samples);
    for (let k = 0; k < spectrum.magnitudes.length; k++) {
      expect(spectrum.magnitudes[k]).toBeCloseTo(Math.hypot(direct.re[k]!, direct.im[k]!) / 8, 9);
    }
  });

  it("finds a 2 Hz sine at the nearest bin", () => {
    const samples = Array.from({ length: 256 }, (_, index) =>
      Math.sin((2 * Math.PI * 2 * index) / 50),
    );
    const spectrum = magnitudeSpectrum(samples, options);
    let peak = 0;
    for (let index = 1; index < spectrum.magnitudes.length; index++) {
      if (spectrum.magnitudes[index]! > spectrum.magnitudes[peak]!) peak = index;
    }
    expect(spectrum.frequencies[peak]).toBeCloseTo(1.953125, 6);
    expect(spectrum.magnitudes[peak]).toBeGreaterThan(0.4);
  });

  it("satisfies Parseval for an unwindowed signal", () => {
    const samples = [1, -2, 3, 0, -1, 2, -3, 1];
    const spectrum = magnitudeSpectrum(samples, options);
    const energy = samples.reduce((sum, value) => sum + value * value, 0);
    let squared = 0;
    spectrum.magnitudes.forEach((value, index) => {
      const interior = index > 0 && index < spectrum.magnitudes.length - 1;
      squared += (interior ? 2 : 1) * value * value;
    });
    const spectral = squared * samples.length;
    expect(spectral).toBeCloseTo(energy, 8);
  });

  it("Hann window reduces leakage", () => {
    const samples = Array.from({ length: 256 }, (_, index) =>
      Math.sin((2 * Math.PI * 2.3 * index) / 50),
    );
    const hann = magnitudeSpectrum(samples, { ...options, window: "hann" });
    const none = magnitudeSpectrum(samples, options);
    const leakage = (spectrum: typeof hann): number =>
      spectrum.magnitudes.slice(12, 20).reduce((sum, value) => sum + value, 0);
    expect(leakage(hann)).toBeLessThan(leakage(none));
  });

  it("removes the DC component when detrending", () => {
    const samples = Array.from({ length: 64 }, () => 7);
    const spectrum = magnitudeSpectrum(samples, { ...options, detrend: true });
    expect(spectrum.magnitudes[0]).toBeLessThan(1e-9);
  });

  it("handles empty and single-sample input", () => {
    expect(magnitudeSpectrum([], options).magnitudes.length).toBe(0);
    const single = magnitudeSpectrum([3], options);
    expect(single.magnitudes.length).toBe(1);
    expect(Number.isFinite(single.magnitudes[0]!)).toBe(true);
  });

  it("throws for a non-power-of-two without padding", () => {
    expect(() => magnitudeSpectrum([1, 2, 3], options)).toThrow(RangeError);
  });

  it("pads to a power of two", () => {
    const spectrum = magnitudeSpectrum([1, 2, 3], { ...options, padToPowerOfTwo: true });
    expect(spectrum.magnitudes.length).toBe(3);
    expect(spectrum.binHz).toBeCloseTo(50 / 4, 12);
  });

  it("normalises the Hann window over the data, not the zero padding", () => {
    const samples = Array.from({ length: 400 }, () => 3);
    const spectrum = magnitudeSpectrum(samples, {
      sampleRate: 50,
      window: "hann",
      detrend: false,
      padToPowerOfTwo: true,
    });
    // The DC bin of a constant is the constant itself: Σ(c·w)/Σw = c.
    expect(spectrum.magnitudes[0]).toBeCloseTo(3, 12);
  });

  it("is deterministic and reports the sample rate", () => {
    const samples = [1, 2, 3, 4, 5, 6, 7, 8];
    const a = magnitudeSpectrum(samples, options);
    const b = magnitudeSpectrum(samples, options);
    expect([...a.magnitudes]).toEqual([...b.magnitudes]);
    expect(a.sampleRate).toBe(50);
  });
});
