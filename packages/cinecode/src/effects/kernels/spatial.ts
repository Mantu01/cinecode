import { getPooledByteBuffer, getPooledFloat32Buffer } from "./pool.js";

export function kernelSharpen(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  amount: number,
  radiusScale: number,
): void {
  if (amount === 0 || width < 3 || height < 3) return;
  const src = getPooledByteBuffer(data.length, "sharpen-src");
  src.set(data);
  const factor = amount / (4 * radiusScale);
  const stride = width * 4;

  for (let y = 1; y < height - 1; y += 1) {
    let idx = (y * width + 1) * 4;
    for (let x = 1; x < width - 1; x += 1, idx += 4) {
      const top = idx - stride;
      const bot = idx + stride;
      for (let c = 0; c < 4; c += 1) {
        const center = src[idx + c]!;
        const lap = center * 4 - src[idx - 4 + c]! - src[idx + 4 + c]! - src[top + c]! - src[bot + c]!;
        const v = center + lap * factor;
        data[idx + c] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
    }
  }
}

export function kernelChromaKey(
  data: Uint8ClampedArray,
  keyHue: number,
  inner: number,
  outer: number,
  spill: number,
): void {
  const invFeather = 1 / Math.max(1e-6, outer - inner);
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
    const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
    const delta = max - min;
    if (delta === 0 || delta < 0.08 * max) continue;

    let hue: number;
    if (max === r) hue = 60 * (((g - b) / delta + 6) % 6);
    else if (max === g) hue = 60 * ((b - r) / delta + 2);
    else hue = 60 * ((r - g) / delta + 4);

    let diff = Math.abs(hue - keyHue);
    if (diff > 180) diff = 360 - diff;

    if (diff <= inner) {
      data[i + 3] = 0;
      continue;
    }
    if (diff > outer) {
      if (spill > 0) {
        const strength = Math.max(0, Math.min(1, 1 - diff / 180)) * spill;
        if (strength > 0) {
          const avg = (r + g + b) * (1 / 3);
          data[i] = Math.round(r + (avg - r) * strength);
          data[i + 1] = Math.round(g + (avg - g) * strength);
          data[i + 2] = Math.round(b + (avg - b) * strength);
        }
      }
      continue;
    }
    const f = (diff - inner) * invFeather;
    const af = f * f * (3 - 2 * f);
    data[i + 3] = Math.round(data[i + 3]! * af);
    if (spill > 0) {
      const strength = Math.max(0, Math.min(1, 1 - diff / 180)) * spill * (1 - af);
      if (strength > 0) {
        const avg = (r + g + b) * (1 / 3);
        data[i] = Math.round(r + (avg - r) * strength);
        data[i + 1] = Math.round(g + (avg - g) * strength);
        data[i + 2] = Math.round(b + (avg - b) * strength);
      }
    }
  }
}

export function kernelMedianDenoise(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  radius: number,
  strength: number,
): void {
  if (strength <= 0 || width <= 0 || height <= 0) return;
  const src = getPooledByteBuffer(data.length, "denoise-src");
  src.set(data);
  const windowSize = (radius * 2 + 1) * (radius * 2 + 1);
  const samples = getPooledByteBuffer(windowSize, "denoise-win");
  const keep = 1 - strength;

  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      const outIdx = (y * width + x) * 4;
      for (let c = 0; c < 3; c += 1) {
        let count = 0;
        for (let sy = y0; sy <= y1; sy += 1) {
          let rowIdx = (sy * width + x0) * 4 + c;
          for (let sx = x0; sx <= x1; sx += 1, rowIdx += 4) {
            samples[count++] = src[rowIdx]!;
          }
        }
        // Note: insertion sort on small pooled window avoids JS array allocation
        for (let i = 1; i < count; i += 1) {
          const val = samples[i]!;
          let j = i - 1;
          while (j >= 0 && samples[j]! > val) {
            samples[j + 1] = samples[j]!;
            j -= 1;
          }
          samples[j + 1] = val;
        }
        const med = samples[count >> 1]!;
        data[outIdx + c] = Math.round(src[outIdx + c]! * keep + med * strength);
      }
    }
  }
}

export function kernelBilateralDenoise(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  radius: number,
  colorSigma: number,
  strength: number,
): void {
  if (strength <= 0 || width <= 0 || height <= 0) return;
  const src = getPooledByteBuffer(data.length, "denoise-src");
  src.set(data);
  const tmp = getPooledByteBuffer(data.length, "denoise-tmp");
  const rangeLut = getPooledFloat32Buffer(256, "denoise-range");
  const invColorDenom = -1 / (2 * colorSigma * colorSigma);
  for (let d = 0; d < 256; d += 1) {
    rangeLut[d] = Math.exp(d * d * invColorDenom);
  }
  const spatialSigma = Math.max(0.5, radius);
  const invSpatialDenom = -1 / (2 * spatialSigma * spatialSigma);
  const kernelLen = radius * 2 + 1;
  const spatialLut = getPooledFloat32Buffer(kernelLen, "denoise-spatial");
  for (let k = -radius; k <= radius; k += 1) {
    spatialLut[k + radius] = Math.exp(k * k * invSpatialDenom);
  }

  for (let y = 0; y < height; y += 1) {
    const rowBase = y * width;
    for (let x = 0; x < width; x += 1) {
      const idx = (rowBase + x) * 4;
      for (let c = 0; c < 3; c += 1) {
        const center = src[idx + c]!;
        let wSum = 0;
        let vSum = 0;
        for (let k = -radius; k <= radius; k += 1) {
          const sx = x + k < 0 ? 0 : x + k >= width ? width - 1 : x + k;
          const val = src[(rowBase + sx) * 4 + c]!;
          const diff = val > center ? val - center : center - val;
          const w = spatialLut[k + radius]! * rangeLut[diff]!;
          wSum += w;
          vSum += val * w;
        }
        tmp[idx + c] = wSum > 0 ? vSum / wSum : center;
      }
      tmp[idx + 3] = src[idx + 3]!;
    }
  }

  const keep = 1 - strength;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      for (let c = 0; c < 3; c += 1) {
        const center = tmp[idx + c]!;
        let wSum = 0;
        let vSum = 0;
        for (let k = -radius; k <= radius; k += 1) {
          const sy = y + k < 0 ? 0 : y + k >= height ? height - 1 : y + k;
          const val = tmp[(sy * width + x) * 4 + c]!;
          const diff = val > center ? val - center : center - val;
          const w = spatialLut[k + radius]! * rangeLut[diff]!;
          wSum += w;
          vSum += val * w;
        }
        const denoised = wSum > 0 ? vSum / wSum : center;
        data[idx + c] = Math.round(src[idx + c]! * keep + denoised * strength);
      }
    }
  }
}

export function kernelChromaticAberration(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  shiftX: number,
  shiftY: number,
  radial: boolean,
): void {
  if ((shiftX === 0 && shiftY === 0) || width <= 0 || height <= 0) return;
  const src = getPooledByteBuffer(data.length, "ca-src");
  src.set(data);
  const cx = width * 0.5;
  const cy = height * 0.5;
  const maxDist = Math.hypot(cx, cy) || 1;
  const invMaxDist = 1 / maxDist;

  for (let y = 0; y < height; y += 1) {
    const dy = y - cy;
    for (let x = 0; x < width; x += 1) {
      const factor = radial ? Math.hypot(x - cx, dy) * invMaxDist : 1;
      const ox = Math.round(shiftX * factor);
      const oy = Math.round(shiftY * factor);
      const rx = x + ox < 0 ? 0 : x + ox >= width ? width - 1 : x + ox;
      const ry = y + oy < 0 ? 0 : y + oy >= height ? height - 1 : y + oy;
      const bx = x - ox < 0 ? 0 : x - ox >= width ? width - 1 : x - ox;
      const by = y - oy < 0 ? 0 : y - oy >= height ? height - 1 : y - oy;
      const idx = (y * width + x) * 4;
      data[idx] = src[(ry * width + rx) * 4]!;
      data[idx + 2] = src[(by * width + bx) * 4 + 2]!;
    }
  }
}
