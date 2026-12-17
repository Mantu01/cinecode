import { Canvas, createCanvas } from "@napi-rs/canvas";
import type { EffectInput, EffectProcessor } from "./engine.js";
import { defineEffect, getData, getEffectsEngine, getSessionEffectCache, putData, recordEffectAllocation } from "./engine.js";
import type { RenderSession } from "../renderer/session-types.js";
import { blendOverlayCanvas } from "./overlay.js";
import { uniformMargin } from "../renderer/bounds/types.js";
import { deriveSeed, hashUnit, mix32, noise2d, random } from "../core/random/index.js";
import { clamp01, clampByte } from "../shared/math.js";
import { LruCache } from "../shared/lru-cache.js";

export type FilmGrainType = "monochrome" | "color" | "highlight-weighted";
export type FilmAgingLevel = "light" | "moderate" | "heavy";

export interface FilmGrainParams {
  amount?: number;
  intensity?: number;
  size?: number;
  type?: FilmGrainType;
  seed?: number;
  speed?: number;
  fps?: number;
  octaves?: number;
  temporalCoherence?: number;
}

export interface FilmScratchParams {
  readonly scratchDensity?: number;
  readonly dustDensity?: number;
  readonly scratchColor?: string;
  readonly aging?: FilmAgingLevel;
  readonly seed?: number;
  readonly fps?: number;
}

const GRAIN_FRAME_PRIME = 2654435761;
const GRAIN_TILE_SIZE = 512;
const GRAIN_TILE_VARIANTS = 4;
const fallbackGrainCache = new LruCache<string, readonly Canvas[]>({ maxEntries: 16 });

function grainCache(session?: RenderSession): LruCache<string, readonly Canvas[]> {
  return session
    ? getSessionEffectCache(session, "film-grain", () => new LruCache<string, readonly Canvas[]>({ maxEntries: 16 }))
    : fallbackGrainCache;
}

export function clearGrainCache(session?: RenderSession): void {
  grainCache(session).clear();
}

function buildGrainTiles(baseSeed: number, size: number, type: FilmGrainType, amplitude: number): readonly Canvas[] {
  const tiles: Canvas[] = [];
  const scaledAmp = Math.min(127, amplitude * 1.015);
  const cols = Math.ceil(GRAIN_TILE_SIZE / size);
  const rows = Math.ceil(GRAIN_TILE_SIZE / size);

  for (let v = 0; v < GRAIN_TILE_VARIANTS; v += 1) {
    const canvas = new Canvas(GRAIN_TILE_SIZE, GRAIN_TILE_SIZE);
    recordEffectAllocation("canvas");
    const ctx = canvas.getContext("2d");
    const imageData = ctx.createImageData(GRAIN_TILE_SIZE, GRAIN_TILE_SIZE);
    const dst = imageData.data;
    const rng = random(mix32((baseSeed ^ Math.imul(v + 1, GRAIN_FRAME_PRIME)) >>> 0));

    for (let by = 0; by < rows; by += 1) {
      for (let bx = 0; bx < cols; bx += 1) {
        const mono = (rng.next() - 0.5) * 2;
        const rVal = clampByte(127.5 + (type === "color" ? (rng.next() - 0.5) * 2 : mono) * scaledAmp);
        const gVal = clampByte(127.5 + (type === "color" ? (rng.next() - 0.5) * 2 : mono) * scaledAmp);
        const bVal = clampByte(127.5 + (type === "color" ? (rng.next() - 0.5) * 2 : mono) * scaledAmp);
        const startX = bx * size;
        const startY = by * size;
        const endY = Math.min(GRAIN_TILE_SIZE, startY + size);
        const endX = Math.min(GRAIN_TILE_SIZE, startX + size);
        for (let y = startY; y < endY; y += 1) {
          for (let x = startX; x < endX; x += 1) {
            const idx = (y * GRAIN_TILE_SIZE + x) * 4;
            dst[idx] = rVal;
            dst[idx + 1] = gVal;
            dst[idx + 2] = bVal;
            dst[idx + 3] = 255;
          }
        }
      }
    }
    ctx.putImageData(imageData, 0, 0);
    tiles.push(canvas);
  }
  return tiles;
}

function getGrainTiles(baseSeed: number, size: number, type: FilmGrainType, amplitude: number, session?: RenderSession): readonly Canvas[] {
  const key = `${baseSeed}:${size}:${type}:${Math.round(amplitude * 100)}`;
  const cache = grainCache(session);
  const cached = cache.get(key);
  if (cached) return cached;
  const tiles = buildGrainTiles(baseSeed, size, type, amplitude);
  cache.set(key, tiles);
  return tiles;
}

function highlightWeight(luminance: number): number {
  const centered = luminance - 0.5;
  return Math.max(0.05, 1 - 4 * centered * centered);
}

export function filmGrain(input: EffectInput, params: FilmGrainParams): void {
  const { width, height } = input;
  const intensity = clamp01(params.intensity ?? params.amount ?? 0.3);
  if (intensity <= 0 || width <= 0 || height <= 0) return;
  const size = Math.max(1, Math.min(4, Math.round(params.size ?? 1)));
  const type = params.type ?? "monochrome";
  const speed = params.speed ?? 1;
  const fps = Math.max(1, params.fps ?? 30);
  const baseSeed = deriveSeed(input.seed, ["effect", "film-grain", params.seed ?? 0]);
  const frameNumber = Math.floor(input.time * fps * speed);
  const frameSeed = (baseSeed ^ Math.imul(frameNumber, GRAIN_FRAME_PRIME)) >>> 0;
  const amplitude = intensity * 255;

  if (getEffectsEngine() === "legacy") {
    const data = getData(input);
    const columns = Math.ceil(width / size);
    const rows = Math.ceil(height / size);
    const rng = random(mix32(frameSeed));
    for (let blockY = 0; blockY < rows; blockY += 1) {
      for (let blockX = 0; blockX < columns; blockX += 1) {
        const mono = (rng.next() - 0.5) * 2;
        const rn = type === "color" ? (rng.next() - 0.5) * 2 : mono;
        const gn = type === "color" ? (rng.next() - 0.5) * 2 : mono;
        const bn = type === "color" ? (rng.next() - 0.5) * 2 : mono;
        const startX = blockX * size;
        const startY = blockY * size;
        for (let y = startY; y < Math.min(height, startY + size); y += 1) {
          for (let x = startX; x < Math.min(width, startX + size); x += 1) {
            const index = (y * width + x) * 4;
            const r = data[index] ?? 0;
            const g = data[index + 1] ?? 0;
            const b = data[index + 2] ?? 0;
            const weight = type === "highlight-weighted" ? highlightWeight((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255) : 1;
            data[index] = clampByte(r + rn * amplitude * weight);
            data[index + 1] = clampByte(g + gn * amplitude * weight);
            data[index + 2] = clampByte(b + bn * amplitude * weight);
          }
        }
      }
    }
    putData(input, data);
    return;
  }

  const tiles = getGrainTiles(baseSeed, size, type, amplitude, input.session);
  const tile = tiles[Math.abs(frameNumber) % tiles.length]!;
  const rng = random(mix32(frameSeed));
  const ox = Math.floor(rng.next() * GRAIN_TILE_SIZE);
  const oy = Math.floor(rng.next() * GRAIN_TILE_SIZE);

  input.ctx.save();
  input.ctx.globalCompositeOperation = "overlay";
  input.ctx.globalAlpha = 1;
  for (let y = -oy; y < height; y += GRAIN_TILE_SIZE) {
    for (let x = -ox; x < width; x += GRAIN_TILE_SIZE) {
      input.ctx.drawImage(tile, x, y);
    }
  }
  input.ctx.restore();
}

export const filmGrainEffect: EffectProcessor = defineEffect({
  name: "film-grain",
  cost: "light",
  native: true,
  margin: () => uniformMargin(0),
  params: {
    amount: { default: 0.3, type: "number" },
    intensity: { default: 0.3, type: "number" },
    size: { default: 1, type: "number" },
    type: { default: "monochrome", type: "string" },
    seed: { default: 0, type: "number" },
    speed: { default: 1, type: "number" },
    fps: { default: 30, type: "number" },
  },
  process: (input, params) => {
    filmGrain(input, {
      amount: params.amount as number | undefined,
      intensity: params.intensity as number | undefined,
      size: params.size as number | undefined,
      type: params.type as FilmGrainType | undefined,
      seed: params.seed as number | undefined,
      speed: params.speed as number | undefined,
      fps: params.fps as number | undefined,
    });
  },
});

const AGING_MULTIPLIERS: Readonly<Record<FilmAgingLevel, number>> = { light: 0.4, moderate: 1, heavy: 2.1 };

export function generateFilmScratch(
  width: number,
  height: number,
  params: FilmScratchParams = {},
  time = 0,
): { readonly scratches: Canvas; readonly dust: Canvas } {
  const fps = Math.max(1, params.fps ?? 30);
  const frame = Math.floor(time * fps);
  const seed = params.seed ?? 11;
  const aging = AGING_MULTIPLIERS[params.aging ?? "moderate"];
  const scratchDensity = clamp01((params.scratchDensity ?? 0.3) * aging);
  const dustDensity = clamp01((params.dustDensity ?? 0.3) * aging);
  const rawColor = params.scratchColor ?? "#ffffff";
  const scratchColor = rawColor.trim().length > 0 ? rawColor : "#ffffff";

  const scratchCanvas = createCanvas(width, height);
  const scratchCtx = scratchCanvas.getContext("2d");
  scratchCtx.strokeStyle = scratchColor;
  const scratchCount = Math.round(scratchDensity * 8);
  for (let index = 0; index < scratchCount; index += 1) {
    const period = 12 + Math.floor(hashUnit(seed, index, 1) * 40);
    const birth = Math.floor(hashUnit(seed, index, 2) * period);
    const lifetime = 1 + Math.floor(hashUnit(seed, index, 3) * 5);
    const age = ((frame - birth) % period + period) % period;
    if (age >= lifetime) continue;
    const x = hashUnit(seed, index, 4) * width;
    const thickness = 1 + hashUnit(seed, index, 5) * 2;
    const top = hashUnit(seed, index, 6) * height * 0.4;
    const length = height * (0.2 + hashUnit(seed, index, 7) * 0.8);
    scratchCtx.globalAlpha = 0.25 + hashUnit(seed, index, 8) * 0.55;
    scratchCtx.lineWidth = thickness;
    scratchCtx.beginPath();
    for (let step = 0; step <= 24; step += 1) {
      const y = top + (length * step) / 24;
      const wobble = noise2d(seed + index, y * 0.02, time * 0.5) * 2.5;
      if (step === 0) scratchCtx.moveTo(x + wobble, y);
      else scratchCtx.lineTo(x + wobble, y);
    }
    scratchCtx.stroke();
  }
  scratchCtx.globalAlpha = 1;

  const dustCanvas = createCanvas(width, height);
  const dustCtx = dustCanvas.getContext("2d");
  const dustCount = Math.round(dustDensity * 40);
  for (let index = 0; index < dustCount; index += 1) {
    const flicker = hashUnit(seed, index, 9);
    const flickerFrame = Math.floor(hashUnit(seed, index, 10) * 3);
    if ((frame + flickerFrame) % 3 !== 0) continue;
    dustCtx.fillStyle = `rgba(0, 0, 0, ${0.35 + flicker * 0.45})`;
    dustCtx.beginPath();
    dustCtx.arc(hashUnit(seed, index, 11) * width, hashUnit(seed, index, 12) * height, 1 + hashUnit(seed, index, 13) * 3.5, 0, Math.PI * 2);
    dustCtx.fill();
  }
  return { scratches: scratchCanvas, dust: dustCanvas };
}

export function filmScratch(input: EffectInput, params: FilmScratchParams = {}): void {
  const generated = generateFilmScratch(input.width, input.height, { ...params, seed: params.seed ?? input.seed }, input.time);
  blendOverlayCanvas(input, generated.scratches, "screen", 0.9);
  blendOverlayCanvas(input, generated.dust, "multiply", 0.8);
}

export const filmScratchEffect: EffectProcessor = defineEffect({
  name: "film-scratch",
  cost: "light",
  native: true,
  params: {
    scratchDensity: { default: 0.3, type: "number" },
    dustDensity: { default: 0.3, type: "number" },
    scratchColor: { default: "#ffffff", type: "string" },
    aging: { default: "moderate", type: "string" },
    seed: { default: 11, type: "number" },
    fps: { default: 30, type: "number" },
  },
  process: (input, params) => {
    filmScratch(input, {
      scratchDensity: params.scratchDensity as number | undefined,
      dustDensity: params.dustDensity as number | undefined,
      scratchColor: params.scratchColor as string | undefined,
      aging: params.aging as FilmAgingLevel | undefined,
      seed: params.seed as number | undefined,
      fps: params.fps as number | undefined,
    });
  },
});
