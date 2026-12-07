import { Canvas } from "@napi-rs/canvas";
import type { EffectInput, EffectProcessor } from "./engine.js";
import { defineEffect, getData, getEffectsEngine, putData, recordEffectAllocation } from "./engine.js";
import { uniformMargin } from "../renderer/bounds/margins.js";
import { deriveSeed } from "../core/random/index.js";

export type FilmGrainType = "monochrome" | "color" | "highlight-weighted";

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

const GRAIN_FRAME_PRIME = 2654435761;
const GRAIN_TILE_SIZE = 512;
const GRAIN_TILE_VARIANTS = 4;
const GRAIN_CACHE_MAX = 16;

const grainTileCache = new Map<string, readonly Canvas[]>();

export function clearFilmGrainCache(): void {
  grainTileCache.clear();
}

function buildGrainTiles(
  baseSeed: number,
  size: number,
  type: FilmGrainType,
  amplitude: number,
): readonly Canvas[] {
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
    const noiseState = { value: mix32((baseSeed ^ Math.imul(v + 1, GRAIN_FRAME_PRIME)) >>> 0) };

    for (let by = 0; by < rows; by += 1) {
      for (let bx = 0; bx < cols; bx += 1) {
        const mono = (nextRandom(noiseState) - 0.5) * 2;
        const rVal = clampByte(127.5 + (type === "color" ? (nextRandom(noiseState) - 0.5) * 2 : mono) * scaledAmp);
        const gVal = clampByte(127.5 + (type === "color" ? (nextRandom(noiseState) - 0.5) * 2 : mono) * scaledAmp);
        const bVal = clampByte(127.5 + (type === "color" ? (nextRandom(noiseState) - 0.5) * 2 : mono) * scaledAmp);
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

function getGrainTiles(
  baseSeed: number,
  size: number,
  type: FilmGrainType,
  amplitude: number,
): readonly Canvas[] {
  const key = `${baseSeed}:${size}:${type}:${Math.round(amplitude * 100)}`;
  const cached = grainTileCache.get(key);
  if (cached) {
    grainTileCache.delete(key);
    grainTileCache.set(key, cached);
    return cached;
  }
  const tiles = buildGrainTiles(baseSeed, size, type, amplitude);
  if (grainTileCache.size >= GRAIN_CACHE_MAX) {
    const oldest = grainTileCache.keys().next().value;
    if (oldest !== undefined) grainTileCache.delete(oldest);
  }
  grainTileCache.set(key, tiles);
  return tiles;
}

function mix32(value: number): number {
  let state = value >>> 0;
  state = Math.imul(state ^ (state >>> 16), 0x21f0aaad) >>> 0;
  state = Math.imul(state ^ (state >>> 15), 0x735a2d97) >>> 0;
  return (state ^ (state >>> 15)) >>> 0;
}

function nextRandom(state: { value: number }): number {
  state.value = (state.value + 0x9e3779b9) >>> 0;
  let t = state.value;
  t = Math.imul(t ^ (t >>> 16), 0x21f0aaad) >>> 0;
  t = Math.imul(t ^ (t >>> 15), 0x735a2d97) >>> 0;
  return ((t ^ (t >>> 15)) >>> 0) / 4294967296;
}

function highlightWeight(luminance: number): number {
  const centered = luminance - 0.5;
  return Math.max(0.05, 1 - 4 * centered * centered);
}

export function filmGrain(input: EffectInput, params: FilmGrainParams): void {
  const { width, height } = input;
  const intensity = Math.max(0, Math.min(1, params.intensity ?? params.amount ?? 0.3));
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
    const noiseState = { value: mix32(frameSeed) };

    for (let blockY = 0; blockY < rows; blockY += 1) {
      for (let blockX = 0; blockX < columns; blockX += 1) {
        const monochromeNoise = (nextRandom(noiseState) - 0.5) * 2;
        const redNoise = type === "color" ? (nextRandom(noiseState) - 0.5) * 2 : monochromeNoise;
        const greenNoise = type === "color" ? (nextRandom(noiseState) - 0.5) * 2 : monochromeNoise;
        const blueNoise = type === "color" ? (nextRandom(noiseState) - 0.5) * 2 : monochromeNoise;
        const startX = blockX * size;
        const startY = blockY * size;
        for (let y = startY; y < Math.min(height, startY + size); y += 1) {
          for (let x = startX; x < Math.min(width, startX + size); x += 1) {
            const index = (y * width + x) * 4;
            const r = data[index] ?? 0;
            const g = data[index + 1] ?? 0;
            const b = data[index + 2] ?? 0;
            const weight = type === "highlight-weighted"
              ? highlightWeight((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255)
              : 1;
            data[index] = clampByte(r + redNoise * amplitude * weight);
            data[index + 1] = clampByte(g + greenNoise * amplitude * weight);
            data[index + 2] = clampByte(b + blueNoise * amplitude * weight);
          }
        }
      }
    }
    putData(input, data);
    return;
  }

  const tiles = getGrainTiles(baseSeed, size, type, amplitude);
  const variant = Math.abs(frameNumber) % tiles.length;
  const tile = tiles[variant]!;
  const offsetState = { value: mix32(frameSeed) };
  const ox = Math.floor(nextRandom(offsetState) * GRAIN_TILE_SIZE);
  const oy = Math.floor(nextRandom(offsetState) * GRAIN_TILE_SIZE);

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

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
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

