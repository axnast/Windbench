import { describe, expect, it } from "vitest";

import {
  drydenStep,
  initialTurbulenceState,
} from "../src/core/disturbance/dryden";
import type { DrydenParams } from "../src/core/disturbance/types";
import { magnitudeSpectrum } from "../src/core/signal/fft";

/**
 * Independent check of section 3.2 of docs/v1.2-protocol.md: the realised
 * spectra must match the analytic MIL-F-8785C Dryden forms. The analytic
 * values below are written from the protocol formulas, not read from the
 * implementation, so a shared constant error cannot hide.
 */

const PARAMS: DrydenParams = {
  enabled: true,
  sigmaW: 1.5,
  referenceAirspeed: 7,
  altitude: 5,
  rateHz: 100,
};

const SAMPLE_RATE = 100;
const BURN_IN = 1_000;
const SAMPLE_COUNT = 65_536;
const BLOCK = 4_096;
const HALF = BLOCK / 2;

interface SpectrumEstimate {
  readonly frequencies: Float64Array;
  readonly psd: Float64Array;
}

function hannWeights(count: number): Float64Array {
  const weights = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    weights[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (count - 1)));
  }
  return weights;
}

/** Welch estimate: one-sided PSD in (m/s)^2/Hz, 50 % overlapping Hann blocks. */
function welch(samples: readonly number[]): SpectrumEstimate {
  const weights = hannWeights(BLOCK);
  let windowSum = 0;
  let windowSumSq = 0;
  for (const weight of weights) {
    windowSum += weight;
    windowSumSq += weight * weight;
  }
  const bins = BLOCK / 2 + 1;
  const totals = new Float64Array(bins);
  let frequencies: Float64Array = new Float64Array(bins);
  let blocks = 0;
  for (let start = 0; start + BLOCK <= samples.length; start += HALF) {
    const spectrum = magnitudeSpectrum(samples.slice(start, start + BLOCK), {
      sampleRate: SAMPLE_RATE,
      window: "hann",
      detrend: true,
      padToPowerOfTwo: false,
    });
    frequencies = spectrum.frequencies;
    for (let bin = 0; bin < bins; bin++) {
      const amplitude = spectrum.magnitudes[bin]! * windowSum;
      totals[bin]! += (2 * amplitude * amplitude) / (SAMPLE_RATE * windowSumSq);
    }
    blocks++;
  }
  for (let bin = 0; bin < bins; bin++) totals[bin]! /= blocks;
  return { frequencies, psd: totals };
}

function analyticOneSided(frequencyHz: number): readonly [number, number, number] {
  const heightFeet = PARAMS.altitude / 0.3048;
  const shape = 0.177 + 0.000823 * heightFeet;
  const lengthU = PARAMS.altitude / Math.pow(shape, 1.2);
  const lengthW = PARAMS.altitude;
  const sigmaW = PARAMS.sigmaW;
  const sigmaU = sigmaW / Math.pow(shape, 0.4);
  const speed = PARAMS.referenceAirspeed;
  const omega = 2 * Math.PI * frequencyHz;
  const u = 2 * sigmaU * sigmaU * (2 * speed / lengthU) /
    (omega * omega + (speed / lengthU) * (speed / lengthU));
  const second = (
    sigma: number,
    length: number,
  ): number => {
    const tau = length / speed;
    const squared = omega * tau;
    return 2 * sigma * sigma * tau *
      (1 + 3 * squared * squared) / Math.pow(1 + squared * squared, 2);
  };
  return [u, second(sigmaU, lengthU), second(sigmaW, lengthW)];
}

describe("Dryden shaping-filter spectra", () => {
  it("matches the analytic PSD within 3 dB on all three axes", () => {
    const axes: [number[], number[], number[]] = [[], [], []];
    let state = initialTurbulenceState(12345);
    for (let sample = 0; sample < BURN_IN + SAMPLE_COUNT; sample++) {
      const step = drydenStep(state, PARAMS, 1 / PARAMS.rateHz);
      state = step.state;
      if (sample < BURN_IN) continue;
      for (let axis = 0; axis < 3; axis++) axes[axis]!.push(step.wind[axis]!);
    }

    // Band-integrated comparison: individual Welch bins have several dB of
    // chi-square scatter, but the variance carried by each band is stable.
    // Integrating the analytic PSD over the same bands avoids the slope bias
    // that bin smoothing would introduce near the 0.03 Hz corner.
    const bands: readonly (readonly [number, number])[] = [
      [0.05, 0.2], [0.2, 1], [1, 5], [5, 10],
    ];
    for (const [axis, samples] of axes.entries()) {
      const { frequencies, psd } = welch(samples);
      const binHz = frequencies[1]! - frequencies[0]!;
      for (const [low, high] of bands) {
        let estimated = 0;
        let expected = 0;
        for (let bin = 1; bin < frequencies.length; bin++) {
          const frequency = frequencies[bin]!;
          if (frequency < low || frequency >= high) continue;
          estimated += psd[bin]! * binHz;
          expected += analyticOneSided(frequency)[axis]! * binHz;
        }
        expect(estimated).toBeGreaterThan(0);
        expect(expected).toBeGreaterThan(0);
        expect(Math.abs(10 * Math.log10(estimated / expected))).toBeLessThan(3);
      }
    }
  }, 120_000);
});
