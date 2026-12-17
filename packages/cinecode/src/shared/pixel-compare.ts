/** Single-pass RGBA pixel comparison metrics shared by `compare` and `test`. */

export interface PixelRegion {
  readonly width: number;
  readonly height: number;
}

export interface PixelCompareOptions {
  readonly threshold?: number;
  readonly thresholdMetric?: "max" | "mean";
  readonly overlay?: Uint8ClampedArray;
  readonly dimFactor?: number;
}

export interface PixelCompareResult {
  readonly differingPixels: number;
  readonly diffRatio: number;
  readonly meanDelta: number;
  readonly mse: number;
  readonly psnr: number;
  readonly ssim: number;
}

function toBytes(buffer: Buffer | Uint8ClampedArray): Uint8ClampedArray {
  return buffer instanceof Uint8ClampedArray
    ? buffer
    : new Uint8ClampedArray(buffer.buffer, buffer.byteOffset, buffer.byteLength);
}

/** Compares two RGBA buffers and returns diff counts, mean delta, MSE, PSNR and SSIM. */
export function comparePixels(
  leftInput: Buffer | Uint8ClampedArray,
  rightInput: Buffer | Uint8ClampedArray,
  region: PixelRegion,
  options: PixelCompareOptions = {},
): PixelCompareResult {
  if (!Number.isInteger(region.width) || !Number.isInteger(region.height) || region.width <= 0 || region.height <= 0) {
    throw new RangeError(`Pixel region dimensions must be positive integers, got ${region.width}x${region.height}`);
  }
  const left = toBytes(leftInput);
  const right = toBytes(rightInput);
  const expectedBytes = region.width * region.height * 4;
  if (left.length !== expectedBytes || right.length !== expectedBytes) {
    throw new RangeError(
      `Pixel buffer size mismatch for ${region.width}x${region.height}: expected ${expectedBytes} bytes, got ${left.length} and ${right.length}`,
    );
  }
  const threshold = options.threshold ?? 0;
  const useMean = options.thresholdMetric === "mean";
  const overlay = options.overlay;
  if (overlay && overlay.length !== expectedBytes) {
    throw new RangeError(`Diff overlay buffer size mismatch: expected ${expectedBytes} bytes, got ${overlay.length}`);
  }
  const dimFactor = options.dimFactor ?? 0.35;
  const pixels = region.width * region.height;

  let differingPixels = 0;
  let deltaSum = 0;
  let sqSum = 0;
  let sumA = 0;
  let sumB = 0;
  let sumA2 = 0;
  let sumB2 = 0;
  let sumAB = 0;

  for (let index = 0; index < left.length; index += 4) {
    const ar = left[index]!;
    const ag = left[index + 1]!;
    const ab = left[index + 2]!;
    const aa = left[index + 3]!;
    const br = right[index]!;
    const bg = right[index + 1]!;
    const bb = right[index + 2]!;
    const ba = right[index + 3]!;

    const dr = Math.abs(ar - br);
    const dg = Math.abs(ag - bg);
    const db = Math.abs(ab - bb);
    const da = Math.abs(aa - ba);
    const meanDelta = (dr + dg + db + da) / 4;
    const maxChannel = Math.max(dr, dg, db, da);

    deltaSum += meanDelta;
    sqSum += dr * dr + dg * dg + db * db;

    const lumA = 0.2126 * ar + 0.7152 * ag + 0.0722 * ab;
    const lumB = 0.2126 * br + 0.7152 * bg + 0.0722 * bb;
    sumA += lumA;
    sumB += lumB;
    sumA2 += lumA * lumA;
    sumB2 += lumB * lumB;
    sumAB += lumA * lumB;

    const isDifferent = (useMean ? meanDelta : maxChannel) > threshold;
    if (isDifferent) differingPixels += 1;
    if (overlay) {
      if (isDifferent) {
        overlay[index] = 255;
        overlay[index + 1] = 48;
        overlay[index + 2] = 48;
        overlay[index + 3] = 255;
      } else {
        overlay[index] = Math.round(ar * dimFactor);
        overlay[index + 1] = Math.round(ag * dimFactor);
        overlay[index + 2] = Math.round(ab * dimFactor);
        overlay[index + 3] = 255;
      }
    }
  }

  const mse = sqSum / Math.max(1, pixels * 3);
  const psnr = mse === 0 ? 999 : Math.round(10 * Math.log10((255 * 255) / mse) * 100) / 100;
  const muA = sumA / pixels;
  const muB = sumB / pixels;
  const varA = Math.max(0, sumA2 / pixels - muA * muA);
  const varB = Math.max(0, sumB2 / pixels - muB * muB);
  const cov = sumAB / pixels - muA * muB;
  const c1 = (0.01 * 255) ** 2;
  const c2 = (0.03 * 255) ** 2;
  const denom = (muA * muA + muB * muB + c1) * (varA + varB + c2);
  const ssim = denom > 0 ? Math.round((((2 * muA * muB + c1) * (2 * cov + c2)) / denom) * 10000) / 10000 : 1;

  return {
    differingPixels,
    diffRatio: differingPixels / pixels,
    meanDelta: deltaSum / pixels,
    mse,
    psnr,
    ssim,
  };
}
