import { nextPowerOfTwo, reverseBits } from "../shared/math.js";

export { nextPowerOfTwo, reverseBits };

export interface ComplexArray {
  readonly real: Float32Array;
  readonly imag: Float32Array;
}

export interface Biquad {
  readonly b0: number;
  readonly b1: number;
  readonly b2: number;
  readonly a1: number;
  readonly a2: number;
}

export function lowPassCoefficients(cutoffHz: number, sampleRate: number, q = Math.SQRT1_2): Biquad {
  const omega = (2 * Math.PI * Math.max(1, Math.min(sampleRate * 0.49, cutoffHz))) / sampleRate;
  const cosine = Math.cos(omega);
  const alpha = Math.sin(omega) / (2 * q);
  const a0 = 1 + alpha;
  return {
    b0: ((1 - cosine) / 2) / a0,
    b1: (1 - cosine) / a0,
    b2: ((1 - cosine) / 2) / a0,
    a1: (-2 * cosine) / a0,
    a2: (1 - alpha) / a0,
  };
}

export function highPassCoefficients(cutoffHz: number, sampleRate: number, q = 0.707): Biquad {
  const omega = (2 * Math.PI * Math.max(1, Math.min(sampleRate * 0.49, cutoffHz))) / sampleRate;
  const cosine = Math.cos(omega);
  const alpha = Math.sin(omega) / (2 * q);
  const a0 = 1 + alpha;
  return {
    b0: ((1 + cosine) / 2) / a0,
    b1: (-(1 + cosine)) / a0,
    b2: ((1 + cosine) / 2) / a0,
    a1: (-2 * cosine) / a0,
    a2: (1 - alpha) / a0,
  };
}

export function applyBiquad(input: Float32Array, coefficients: Biquad): Float32Array {
  const { b0, b1, b2, a1, a2 } = coefficients;
  const output = new Float32Array(input.length);
  let state1 = 0;
  let state2 = 0;
  for (let index = 0; index < input.length; index += 1) {
    const sample = input[index] ?? 0;
    const value = b0 * sample + state1;
    state1 = b1 * sample - a1 * value + state2;
    state2 = b2 * sample - a2 * value;
    output[index] = value;
  }
  return output;
}

export function hannWindow(size: number): Float32Array {
  const window = new Float32Array(size);
  for (let i = 0; i < size; i += 1) {
    window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
  }
  return window;
}

export function toMonoSignal(buffer: { readonly channels: number; readonly length: number; readonly data: Float32Array }): Float32Array {
  if (buffer.channels === 1) return buffer.data;
  const output = new Float32Array(buffer.length);
  for (let i = 0; i < buffer.length; i += 1) {
    let sum = 0;
    for (let channel = 0; channel < buffer.channels; channel += 1) {
      sum += buffer.data[i * buffer.channels + channel] ?? 0;
    }
    output[i] = sum / buffer.channels;
  }
  return output;
}

export function fftComplex(input: ComplexArray): ComplexArray {
  const size = input.real.length;
  const real = new Float32Array(input.real);
  const imag = new Float32Array(input.imag);
  const bits = Math.log2(size) | 0;
  for (let i = 0; i < size; i++) {
    const target = reverseBits(i, bits);
    if (target > i) {
      const tmpReal = real[i]!;
      real[i] = real[target]!;
      real[target] = tmpReal;
      const tmpImag = imag[i]!;
      imag[i] = imag[target]!;
      imag[target] = tmpImag;
    }
  }

  for (let len = 2; len <= size; len <<= 1) {
    const angle = (-2 * Math.PI) / len;
    const wReal = Math.cos(angle);
    const wImag = Math.sin(angle);
    for (let start = 0; start < size; start += len) {
      let curReal = 1;
      let curImag = 0;
      for (let offset = 0; offset < len / 2; offset++) {
        const even = start + offset;
        const odd = start + offset + len / 2;
        const oddReal = real[odd]! * curReal - imag[odd]! * curImag;
        const oddImag = real[odd]! * curImag + imag[odd]! * curReal;
        real[odd] = real[even]! - oddReal;
        imag[odd] = imag[even]! - oddImag;
        real[even] = real[even]! + oddReal;
        imag[even] = imag[even]! + oddImag;
        const nextReal = curReal * wReal - curImag * wImag;
        curImag = curReal * wImag + curImag * wReal;
        curReal = nextReal;
      }
    }
  }
  return { real, imag };
}

export function fft(buffer: Float32Array): ComplexArray {
  const size = nextPowerOfTwo(buffer.length);
  const real = new Float32Array(size);
  real.set(buffer);
  return fftComplex({ real, imag: new Float32Array(size) });
}

export function magnitude(result: ComplexArray): Float32Array {
  const output = new Float32Array(result.real.length / 2);
  for (let i = 0; i < output.length; i++) {
    output[i] = Math.hypot(result.real[i]!, result.imag[i]!);
  }
  return output;
}

export function extractBands(magnitudes: Float32Array, bandCount: number, sampleRate: number): Float32Array {
  const bands = new Float32Array(bandCount);
  const nyquist = sampleRate / 2;
  const spectrumSize = magnitudes.length;
  for (let band = 0; band < bandCount; band++) {
    const lowBin = Math.max(0, Math.floor((((band / bandCount) * nyquist) / nyquist) * spectrumSize));
    const highBin = Math.min(spectrumSize, Math.ceil(((((band + 1) / bandCount) * nyquist) / nyquist) * spectrumSize));
    let sum = 0;
    let count = 0;
    for (let bin = lowBin; bin < highBin; bin++) {
      sum += magnitudes[bin]!;
      count++;
    }
    bands[band] = count > 0 ? sum / count : 0;
  }
  return bands;
}

export function extractBandsLogarithmic(magnitudes: Float32Array, bandCount: number, sampleRate: number): Float32Array {
  const bands = new Float32Array(bandCount);
  const nyquist = sampleRate / 2;
  const spectrumSize = magnitudes.length;
  const minFreq = 20;
  for (let band = 0; band < bandCount; band++) {
    const lowFreq = minFreq * Math.pow(nyquist / minFreq, band / bandCount);
    const highFreq = minFreq * Math.pow(nyquist / minFreq, (band + 1) / bandCount);
    const lowBin = Math.max(0, Math.floor((lowFreq / nyquist) * spectrumSize));
    const highBin = Math.min(spectrumSize, Math.ceil((highFreq / nyquist) * spectrumSize));
    let peak = 0;
    for (let bin = lowBin; bin < highBin; bin++) {
      peak = Math.max(peak, magnitudes[bin]!);
    }
    bands[band] = peak;
  }
  return bands;
}
