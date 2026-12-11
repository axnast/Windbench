/**
 * Small dependency-free radix-2 FFT for viewer spectra.
 *
 * Pure and DOM-free. The caller supplies the sample rate; the returned
 * frequency axis is in Hz and the magnitude is normalised by the window sum.
 */

export interface SpectrumOptions {
  readonly sampleRate: number;
  readonly window: "none" | "hann";
  readonly detrend: boolean;
  readonly padToPowerOfTwo: boolean;
}

export interface Spectrum {
  readonly frequencies: Float64Array;
  readonly magnitudes: Float64Array;
  readonly sampleRate: number;
  readonly binHz: number;
}

function nextPowerOfTwo(value: number): number {
  let size = 1;
  while (size < value) size *= 2;
  return size;
}

function fftInPlace(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const reTmp = re[i]!;
      re[i] = re[j]!;
      re[j] = reTmp;
      const imTmp = im[i]!;
      im[i] = im[j]!;
      im[j] = imTmp;
    }
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2;
    const angle = (-2 * Math.PI) / size;
    const stepRe = Math.cos(angle);
    const stepIm = Math.sin(angle);
    for (let start = 0; start < n; start += size) {
      let twiddleRe = 1;
      let twiddleIm = 0;
      for (let offset = 0; offset < half; offset++) {
        const a = start + offset;
        const b = a + half;
        const valueRe = re[b]! * twiddleRe - im[b]! * twiddleIm;
        const valueIm = re[b]! * twiddleIm + im[b]! * twiddleRe;
        re[b] = re[a]! - valueRe;
        im[b] = im[a]! - valueIm;
        re[a] = re[a]! + valueRe;
        im[a] = im[a]! + valueIm;
        const nextRe = twiddleRe * stepRe - twiddleIm * stepIm;
        twiddleIm = twiddleRe * stepIm + twiddleIm * stepRe;
        twiddleRe = nextRe;
      }
    }
  }
}

export function magnitudeSpectrum(
  samples: readonly number[],
  options: SpectrumOptions,
): Spectrum {
  if (!Number.isFinite(options.sampleRate) || options.sampleRate <= 0) {
    throw new RangeError("sampleRate must be finite and positive");
  }
  if (samples.length === 0) {
    return {
      frequencies: new Float64Array(0),
      magnitudes: new Float64Array(0),
      sampleRate: options.sampleRate,
      binHz: options.sampleRate,
    };
  }
  const count = options.padToPowerOfTwo
    ? nextPowerOfTwo(samples.length)
    : samples.length;
  if ((count & (count - 1)) !== 0) {
    throw new RangeError("sample count must be a power of two when padding is disabled");
  }

  let mean = 0;
  if (options.detrend) {
    for (const sample of samples) mean += sample;
    mean /= samples.length;
  }
  const window = new Float64Array(count);
  let windowSum = 0;
  // The window spans the real samples only; the zero-padded tail must not
  // dilute its shape or its coherent gain.
  for (let index = 0; index < samples.length; index++) {
    window[index] =
      options.window === "hann" && samples.length > 1
        ? 0.5 * (1 - Math.cos((2 * Math.PI * index) / (samples.length - 1)))
        : 1;
    windowSum += window[index]!;
  }
  if (windowSum <= 0) windowSum = 1;

  const re = new Float64Array(count);
  const im = new Float64Array(count);
  for (let index = 0; index < samples.length; index++) {
    re[index] = (samples[index]! - mean) * window[index]!;
  }
  fftInPlace(re, im);

  const bins = count / 2 + 1;
  const frequencies = new Float64Array(bins);
  const magnitudes = new Float64Array(bins);
  const binHz = options.sampleRate / count;
  for (let index = 0; index < bins; index++) {
    frequencies[index] = index * binHz;
    magnitudes[index] = Math.hypot(re[index]!, im[index]!) / windowSum;
  }
  return { frequencies, magnitudes, sampleRate: options.sampleRate, binHz };
}
