export function yuv420pByteLength(width: number, height: number): number {
  const w = Math.max(2, width & ~1);
  const h = Math.max(2, height & ~1);
  return (w * h * 3) >> 1;
}

/**
 * Converts canonical straight RGBA to BT.709 limited-range planar YUV 4:2:0.
 * Uses integer fixed-point arithmetic (15-bit scale) for deterministic rounding.
 */
export function rgbaToYuv420pBt709(
  rgba: Uint8Array,
  width: number,
  height: number,
  out?: Uint8Array,
): Uint8Array {
  const w = width & ~1;
  const h = height & ~1;
  const ySize = w * h;
  const uvSize = ySize >> 2;
  const dst = out && out.byteLength >= ySize + uvSize * 2 ? out : new Uint8Array(ySize + uvSize * 2);

  // Fixed-point 15-bit (scale = 32768) BT.709 limited-range coefficients
  for (let y = 0; y < h; y += 1) {
    const rowOffset = y * width * 4;
    const yRow = y * w;
    for (let x = 0; x < w; x += 1) {
      const i = rowOffset + x * 4;
      const r = rgba[i]!;
      const g = rgba[i + 1]!;
      const b = rgba[i + 2]!;
      const luma = ((5983 * r + 20127 * g + 2032 * b + 16384) >> 15) + 16;
      dst[yRow + x] = luma < 16 ? 16 : luma > 235 ? 235 : luma;
    }
  }

  let uvIdx = 0;
  const uBase = ySize;
  const vBase = ySize + uvSize;
  const stride = width * 4;
  for (let y = 0; y < h; y += 2) {
    const row0 = y * stride;
    const row1 = row0 + stride;
    for (let x = 0; x < w; x += 2) {
      const i00 = row0 + x * 4;
      const i01 = i00 + 4;
      const i10 = row1 + x * 4;
      const i11 = i10 + 4;
      const r = (rgba[i00]! + rgba[i01]! + rgba[i10]! + rgba[i11]! + 2) >> 2;
      const g = (rgba[i00 + 1]! + rgba[i01 + 1]! + rgba[i10 + 1]! + rgba[i11 + 1]! + 2) >> 2;
      const b = (rgba[i00 + 2]! + rgba[i01 + 2]! + rgba[i10 + 2]! + rgba[i11 + 2]! + 2) >> 2;

      const u = ((-3298 * r - 11094 * g + 14392 * b + 16384) >> 15) + 128;
      const v = ((14392 * r - 13073 * g - 1320 * b + 16384) >> 15) + 128;
      dst[uBase + uvIdx] = u < 16 ? 16 : u > 240 ? 240 : u;
      dst[vBase + uvIdx] = v < 16 ? 16 : v > 240 ? 240 : v;
      uvIdx += 1;
    }
  }

  return dst;
}
