import type { EffectInput, EffectProcessor } from "./engine.js";
import { defineEffect } from "./engine.js";
import { pooledBytes, withFramePixels } from "./kernels/index.js";
import { uniformMargin } from "../renderer/bounds/types.js";
import { deriveSeed, random, type SeededRandom } from "../core/random/index.js";
import { clamp, clamp01, sampleBilinearChannel as sampleBilinear } from "../shared/math.js";

export interface ChromaticAberrationCenter {
  readonly x: number;
  readonly y: number;
}

export interface ChromaticAberrationParams {
  intensity?: number;
  centerX?: number;
  centerY?: number;
  center?: ChromaticAberrationCenter;
  radial?: boolean;
  power?: number;
}

export function chromaticAberration(input: EffectInput, params: ChromaticAberrationParams = {}): void {
  const { width, height } = input;
  const radial = params.radial !== false;
  const power = Math.max(0.1, params.power ?? 2);
  const maxDisplacement = (params.intensity ?? 0.003) * Math.max(width, height);
  const cx = clamp((params.center?.x ?? params.centerX ?? 0.5) * width, 0, width);
  const cy = clamp((params.center?.y ?? params.centerY ?? 0.5) * height, 0, height);
  const maxDist = Math.max(1, Math.hypot(cx, cy), Math.hypot(width - cx, cy), Math.hypot(cx, height - cy), Math.hypot(width - cx, height - cy));

  withFramePixels(input, (data) => {
    const source = pooledBytes(data.length, "ca-src");
    source.set(data);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = (y * width + x) * 4;
        if (!radial) {
          const shift = maxDisplacement * (x / width);
          data[index] = sampleBilinear(source, width, height, x + shift, y, 0);
          data[index + 2] = sampleBilinear(source, width, height, x - shift, y, 2);
          continue;
        }
        const dx = x - cx;
        const dy = y - cy;
        const distance = Math.hypot(dx, dy);
        if (distance < 0.0001) continue;
        const displacement = maxDisplacement * Math.pow(distance / maxDist, power);
        const dirX = dx / distance;
        const dirY = dy / distance;
        data[index] = sampleBilinear(source, width, height, x + dirX * displacement, y + dirY * displacement, 0);
        data[index + 2] = sampleBilinear(source, width, height, x - dirX * displacement, y - dirY * displacement, 2);
      }
    }
  });
}

export const chromaticAberrationEffect: EffectProcessor = defineEffect({
  name: "chromatic-aberration",
  cost: "medium",
  native: false,
  margin: (params) => uniformMargin(Math.ceil(Math.abs(Number(params.intensity ?? 0.003)) * 1920)),
  params: {
    intensity: { default: 0.003, type: "number" },
    radial: { default: true, type: "boolean" },
    power: { default: 2, type: "number" },
  },
  process: (input, params) => {
    chromaticAberration(input, {
      intensity: params.intensity as number,
      radial: params.radial as boolean | undefined,
      power: params.power as number | undefined,
      center: params.center as ChromaticAberrationCenter | undefined,
      centerX: params.centerX as number | undefined,
      centerY: params.centerY as number | undefined,
    });
  },
});

export interface GlitchParams {
  intensity?: number;
  sliceCount?: number;
  blockSize?: number;
  chromaSplit?: number;
  rgbShuffle?: boolean;
  seedOffset?: number;
}

interface SliceOp {
  readonly y: number;
  readonly height: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly shuffle: boolean;
}

interface ResolvedGlitchParams {
  readonly intensity: number;
  readonly sliceCount: number;
  readonly blockSize: number;
  readonly chromaSplit: number;
  readonly rgbShuffle: boolean;
}

function buildSliceOps(rng: SeededRandom, input: EffectInput, params: ResolvedGlitchParams): readonly SliceOp[] {
  const sliceHeight = Math.max(1, Math.floor(input.height / params.sliceCount));
  const ops: SliceOp[] = [];
  for (let y = 0; y < input.height; y += sliceHeight) {
    const roll = rng.next();
    const offsetX = roll < 0.3 * params.intensity ? Math.round((rng.next() * 2 - 1) * params.intensity * 30) : 0;
    const offsetY = roll < 0.1 * params.intensity ? Math.round((rng.next() * 2 - 1) * params.intensity * 10) : 0;
    const corrupt = roll > 1 - 0.15 * params.intensity;
    // Note: advance RNG consistently to preserve deterministic block corruption output
    if (corrupt) rng.next();
    rng.next();
    const shuffle = params.rgbShuffle && roll > 1 - 0.05 * params.intensity;
    ops.push({ y, height: sliceHeight, offsetX, offsetY, shuffle });
  }
  return ops;
}

function copyPixel(source: Uint8ClampedArray, srcX: number, srcY: number, dest: Uint8ClampedArray, destX: number, destY: number, width: number): void {
  const srcIndex = (srcY * width + srcX) * 4;
  const destIndex = (destY * width + destX) * 4;
  for (let c = 0; c < 4; c += 1) dest[destIndex + c] = source[srcIndex + c]!;
}

function applySliceDisplacement(working: Uint8ClampedArray, source: Uint8ClampedArray, width: number, height: number, ops: readonly SliceOp[]): void {
  for (const op of ops) {
    for (let row = 0; row < op.height && op.y + row < height; row += 1) {
      const srcY = clamp(op.y + row + op.offsetY, 0, height - 1);
      for (let x = 0; x < width; x += 1) {
        copyPixel(source, clamp(x - op.offsetX, 0, width - 1), srcY, working, x, op.y + row, width);
      }
    }
    if (op.shuffle) {
      const rows = Math.min(op.height, height - op.y);
      for (let row = 0; row < rows; row += 1) {
        for (let x = 0; x < width; x += 1) {
          const index = ((op.y + row) * width + x) * 4;
          const r = dataSwap(working, index);
          working[index] = working[index + 1]!;
          working[index + 1] = working[index + 2]!;
          working[index + 2] = r;
        }
      }
    }
  }
}

function dataSwap(data: Uint8ClampedArray, index: number): number {
  return data[index]!;
}

function applyBlockCorruption(rng: SeededRandom, data: Uint8ClampedArray, width: number, height: number, params: ResolvedGlitchParams): void {
  const blockCount = Math.round(params.intensity * 6);
  for (let block = 0; block < blockCount; block += 1) {
    const size = Math.round(params.blockSize * (0.3 + rng.next() * 0.7));
    const x0 = Math.floor(rng.next() * width);
    const y0 = Math.floor(rng.next() * height);
    const type = (["noise", "copy", "stretch"] as const)[Math.floor(rng.next() * 3)]!;
    const fromY = Math.floor(rng.next() * height);
    for (let y = y0; y < Math.min(height, y0 + size); y += 1) {
      for (let x = x0; x < Math.min(width, x0 + size); x += 1) {
        if (type === "noise") {
          const index = (y * width + x) * 4;
          data[index] = rng.next() * 255;
          data[index + 1] = rng.next() * 255;
          data[index + 2] = rng.next() * 255;
        } else {
          const srcY = clamp(type === "copy" ? fromY + (y - y0) : y0, 0, height - 1);
          copyPixel(data, x, srcY, data, x, y, width);
        }
      }
    }
  }
}

function applyChromaSplit(data: Uint8ClampedArray, width: number, height: number, amount: number): void {
  const shift = Math.max(1, Math.round(amount * 6));
  const copy = pooledBytes(data.length, "glitch-chroma");
  copy.set(data);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      data[index] = copy[(y * width + clamp(x - shift, 0, width - 1)) * 4]!;
      data[index + 2] = copy[(y * width + clamp(x + shift, 0, width - 1)) * 4 + 2]!;
    }
  }
}

export function glitch(input: EffectInput, params: GlitchParams): void {
  const resolved: ResolvedGlitchParams = {
    intensity: clamp01(params.intensity ?? 0.5),
    sliceCount: Math.max(1, Math.min(100, Math.round(params.sliceCount ?? 20))),
    blockSize: Math.max(4, Math.min(256, Math.round(params.blockSize ?? 64))),
    chromaSplit: clamp01(params.chromaSplit ?? 0.3),
    rgbShuffle: params.rgbShuffle ?? true,
  };
  if (resolved.intensity === 0) return;
  const rng = random(deriveSeed(input.seed, ["effect", "glitch", params.seedOffset ?? 0]));
  withFramePixels(input, (working, width, height) => {
    const source = pooledBytes(working.length, "glitch-src");
    source.set(working);
    applySliceDisplacement(working, source, width, height, buildSliceOps(rng, input, resolved));
    applyBlockCorruption(rng, working, width, height, resolved);
    if (resolved.chromaSplit > 0) applyChromaSplit(working, width, height, resolved.chromaSplit);
  });
}

export const glitchEffect: EffectProcessor = defineEffect({
  name: "glitch",
  cost: "medium",
  native: false,
  margin: (params) => uniformMargin(Math.round(Number(params.intensity ?? 0.5) * 30)),
  params: {
    intensity: { default: 0.5, type: "number" },
    sliceCount: { default: 20, type: "number" },
    blockSize: { default: 64, type: "number" },
    chromaSplit: { default: 0.3, type: "number" },
    rgbShuffle: { default: true, type: "boolean" },
    seedOffset: { default: 0, type: "number" },
  },
  process: (input, params) => {
    glitch(input, {
      intensity: params.intensity as number | undefined,
      sliceCount: params.sliceCount as number | undefined,
      blockSize: params.blockSize as number | undefined,
      chromaSplit: params.chromaSplit as number | undefined,
      rgbShuffle: params.rgbShuffle as boolean | undefined,
      seedOffset: params.seedOffset as number | undefined,
    });
  },
});
