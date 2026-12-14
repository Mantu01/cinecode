import { getPooledByteBuffer, getPooledFloat32Buffer } from "./kernels/pool.js";

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function sampleBilinear(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
): [number, number, number, number] {
  const cx = x < 0 ? 0 : x > width - 1 ? width - 1 : x;
  const cy = y < 0 ? 0 : y > height - 1 ? height - 1 : y;
  const x0 = Math.floor(cx), y0 = Math.floor(cy);
  const x1 = x0 + 1 < width ? x0 + 1 : x0;
  const y1 = y0 + 1 < height ? y0 + 1 : y0;
  const fx = cx - x0, fy = cy - y0;
  const i00 = (y0 * width + x0) * 4, i10 = (y0 * width + x1) * 4;
  const i01 = (y1 * width + x0) * 4, i11 = (y1 * width + x1) * 4;
  const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
  return [
    src[i00]! * w00 + src[i10]! * w10 + src[i01]! * w01 + src[i11]! * w11,
    src[i00 + 1]! * w00 + src[i10 + 1]! * w10 + src[i01 + 1]! * w01 + src[i11 + 1]! * w11,
    src[i00 + 2]! * w00 + src[i10 + 2]! * w10 + src[i01 + 2]! * w01 + src[i11 + 2]! * w11,
    src[i00 + 3]! * w00 + src[i10 + 3]! * w10 + src[i01 + 3]! * w01 + src[i11 + 3]! * w11,
  ];
}

export function kernelRadialBlur(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  cx: number,
  cy: number,
  strength: number,
  samples: number,
  mode: "zoom" | "spin",
): void {
  if (strength === 0 || samples <= 1) return;
  const src = getPooledByteBuffer(data.length, "anime-radial-src");
  src.set(data);
  const fx = Math.abs(cx) <= 1 ? cx * width : cx;
  const fy = Math.abs(cy) <= 1 ? cy * height : cy;
  const count = Math.max(2, Math.min(32, Math.floor(samples)));

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let rSum = 0, gSum = 0, bSum = 0, aSum = 0;
      const vx = x - fx, vy = y - fy;
      for (let i = 0; i < count; i++) {
        const u = i / (count - 1);
        let sxPos: number, syPos: number;
        if (mode === "spin") {
          const ang = (u - 0.5) * strength * 0.4;
          const ca = Math.cos(ang), sa = Math.sin(ang);
          sxPos = fx + vx * ca - vy * sa;
          syPos = fy + vx * sa + vy * ca;
        } else {
          const s = 1 - u * strength * 0.5;
          sxPos = fx + vx * s;
          syPos = fy + vy * s;
        }
        const [r, g, b, a] = sampleBilinear(src, width, height, sxPos, syPos);
        rSum += r * a;
        gSum += g * a;
        bSum += b * a;
        aSum += a;
      }
      const idx = (y * width + x) * 4;
      const outA = aSum / count;
      if (outA > 0) {
        data[idx] = clampByte(rSum / aSum);
        data[idx + 1] = clampByte(gSum / aSum);
        data[idx + 2] = clampByte(bSum / aSum);
        data[idx + 3] = clampByte(outA);
      } else {
        data[idx] = data[idx + 1] = data[idx + 2] = data[idx + 3] = 0;
      }
    }
  }
}

export function kernelDirectionalBlur(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  angleDeg: number,
  distancePx: number,
  samples: number,
): void {
  if (distancePx <= 0 || samples <= 1) return;
  const src = getPooledByteBuffer(data.length, "anime-dir-src");
  src.set(data);
  const rad = (angleDeg * Math.PI) / 180;
  const dx = Math.cos(rad) * distancePx;
  const dy = Math.sin(rad) * distancePx;
  const count = Math.max(2, Math.min(32, Math.floor(samples)));

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let rSum = 0, gSum = 0, bSum = 0, aSum = 0;
      for (let i = 0; i < count; i++) {
        const t = i / (count - 1) - 0.5;
        const [r, g, b, a] = sampleBilinear(src, width, height, x + dx * t, y + dy * t);
        rSum += r * a;
        gSum += g * a;
        bSum += b * a;
        aSum += a;
      }
      const idx = (y * width + x) * 4;
      const outA = aSum / count;
      if (outA > 0) {
        data[idx] = clampByte(rSum / aSum);
        data[idx + 1] = clampByte(gSum / aSum);
        data[idx + 2] = clampByte(bSum / aSum);
        data[idx + 3] = clampByte(outA);
      } else {
        data[idx] = data[idx + 1] = data[idx + 2] = data[idx + 3] = 0;
      }
    }
  }
}

export function kernelInvert(data: Uint8ClampedArray, strength: number): void {
  const s = Math.max(0, Math.min(1, strength));
  if (s === 0) return;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    data[i] = clampByte(data[i]! + s * (255 - 2 * data[i]!));
    data[i + 1] = clampByte(data[i + 1]! + s * (255 - 2 * data[i + 1]!));
    data[i + 2] = clampByte(data[i + 2]! + s * (255 - 2 * data[i + 2]!));
  }
}

export function kernelThreshold(
  data: Uint8ClampedArray,
  cutoff: number,
  darkRgb: readonly [number, number, number],
  lightRgb: readonly [number, number, number],
  strength: number,
): void {
  const s = Math.max(0, Math.min(1, strength));
  if (s === 0) return;
  const invS = 1 - s;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const r = data[i]!, g = data[i + 1]!, b = data[i + 2]!;
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const target = luma >= cutoff ? lightRgb : darkRgb;
    data[i] = clampByte(r * invS + target[0] * s);
    data[i + 1] = clampByte(g * invS + target[1] * s);
    data[i + 2] = clampByte(b * invS + target[2] * s);
  }
}

export function kernelPosterize(
  data: Uint8ClampedArray,
  levels: number,
  strength: number,
  inkThreshold: number,
  inkRgb: readonly [number, number, number],
): void {
  const s = Math.max(0, Math.min(1, strength));
  if (s === 0) return;
  const lvl = Math.max(2, Math.floor(levels));
  const step = 255 / (lvl - 1);
  const invS = 1 - s;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const r = data[i]!, g = data[i + 1]!, b = data[i + 2]!;
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (inkThreshold > 0 && luma < inkThreshold) {
      data[i] = clampByte(r * invS + inkRgb[0] * s);
      data[i + 1] = clampByte(g * invS + inkRgb[1] * s);
      data[i + 2] = clampByte(b * invS + inkRgb[2] * s);
      continue;
    }
    const qr = Math.round(r / step) * step;
    const qg = Math.round(g / step) * step;
    const qb = Math.round(b / step) * step;
    data[i] = clampByte(r * invS + qr * s);
    data[i + 1] = clampByte(g * invS + qg * s);
    data[i + 2] = clampByte(b * invS + qb * s);
  }
}

export function kernelOutline(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  thickness: number,
  colorRgb: readonly [number, number, number],
  alphaThreshold: number,
): void {
  if (thickness <= 0 || width <= 0 || height <= 0) return;
  const src = getPooledByteBuffer(data.length, "anime-outline-src");
  src.set(data);
  const pixelCount = width * height;
  const dist = getPooledFloat32Buffer(pixelCount, "anime-outline-dist");
  const INF = 1e6;
  const SQRT2 = Math.SQRT2;

  for (let p = 0; p < pixelCount; p++) {
    dist[p] = src[p * 4 + 3]! >= alphaThreshold ? 0 : INF;
  }
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const p = row + x;
      let d = dist[p]!;
      if (d === 0) continue;
      if (x > 0) d = Math.min(d, dist[p - 1]! + 1);
      if (y > 0) {
        d = Math.min(d, dist[p - width]! + 1);
        if (x > 0) d = Math.min(d, dist[p - width - 1]! + SQRT2);
        if (x + 1 < width) d = Math.min(d, dist[p - width + 1]! + SQRT2);
      }
      dist[p] = d;
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    const row = y * width;
    for (let x = width - 1; x >= 0; x--) {
      const p = row + x;
      let d = dist[p]!;
      if (x + 1 < width) d = Math.min(d, dist[p + 1]! + 1);
      if (y + 1 < height) {
        d = Math.min(d, dist[p + width]! + 1);
        if (x + 1 < width) d = Math.min(d, dist[p + width + 1]! + SQRT2);
        if (x > 0) d = Math.min(d, dist[p + width - 1]! + SQRT2);
      }
      dist[p] = d;
      if (d <= thickness + 0.5) {
        const idx = p * 4;
        const srcA = src[idx + 3]! / 255;
        if (srcA >= 1) continue;
        const outA = Math.max(0, Math.min(1, thickness + 0.5 - d));
        const finalA = srcA + outA * (1 - srcA);
        if (finalA > 0) {
          const invF = 1 / finalA;
          data[idx] = clampByte((src[idx]! * srcA + colorRgb[0] * outA * (1 - srcA)) * invF);
          data[idx + 1] = clampByte((src[idx + 1]! * srcA + colorRgb[1] * outA * (1 - srcA)) * invF);
          data[idx + 2] = clampByte((src[idx + 2]! * srcA + colorRgb[2] * outA * (1 - srcA)) * invF);
          data[idx + 3] = clampByte(finalA * 255);
        }
      }
    }
  }
}
