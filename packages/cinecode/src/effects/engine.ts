import { Canvas } from "@napi-rs/canvas";
import type { SKRSContext2D } from "@napi-rs/canvas";
import {
  kernelBrightness,
  kernelContrast,
  kernelHueRotate,
  kernelNoise,
  kernelSaturation,
  withFramePixels,
} from "./kernels/index.js";

import { ByteBoundedCache } from "../renderer/pool.js";
import type { Margin } from "../renderer/bounds/types.js";
import type { RenderSession } from "../renderer/session-types.js";

/** Pool of temporary canvases for effect processing, byte-bounded with LRU. */
const tempCanvasPool = new ByteBoundedCache<string, Canvas>(
  "effect-canvases",
  128 * 1024 * 1024,
  (canvas) => canvas.width * canvas.height * 4,
);

export type EffectCost = "light" | "medium" | "heavy";
export type EffectsEngineMode = "v2" | "legacy";

export interface EffectAllocationCounts {
  readonly canvas: number;
  readonly buffer: number;
}

const allocationCounts = { canvas: 0, buffer: 0 };
let effectsEngineMode: EffectsEngineMode =
  typeof process !== "undefined" && process.env?.CINECODE_EFFECTS_ENGINE === "legacy" ? "legacy" : "v2";

export function setEffectsEngine(mode: EffectsEngineMode): void {
  effectsEngineMode = mode;
}

export function getEffectsEngine(): EffectsEngineMode {
  return effectsEngineMode;
}

export function recordEffectAllocation(kind: "canvas" | "buffer", count = 1): void {
  allocationCounts[kind] += count;
}

export function allocCounts(): EffectAllocationCounts {
  return { canvas: allocationCounts.canvas, buffer: allocationCounts.buffer };
}

export function resetAllocCounts(): void {
  allocationCounts.canvas = 0;
  allocationCounts.buffer = 0;
}

const sessionEffectCaches = new WeakMap<RenderSession, Map<string, unknown>>();
const fallbackEffectCaches = new Map<string, unknown>();

/** Returns a slot-scoped cache bound to `session` when provided, or fallback standalone storage. */
export function getSessionEffectCache<C>(
  session: RenderSession | undefined,
  slot: string,
  create: () => C,
): C {
  const store = session
    ? (() => {
        let map = sessionEffectCaches.get(session);
        if (!map) {
          map = new Map();
          sessionEffectCaches.set(session, map);
        }
        return map;
      })()
    : fallbackEffectCaches;
  let value = store.get(slot) as C | undefined;
  if (value === undefined) {
    value = create();
    store.set(slot, value);
  }
  return value;
}

export function getTempCanvas(width: number, height: number, slot = "default", session?: RenderSession): Canvas {
  const key = `${width}x${height}:${slot}`;
  const pool = session?.effectTempCanvases ?? tempCanvasPool;
  let canvas = pool.get(key);
  if (!canvas) {
    canvas = new Canvas(width, height);
    recordEffectAllocation("canvas");
    pool.set(key, canvas);
  }
  return canvas;
}

/** Drops every pooled standalone effect canvas; called between render jobs. */
export function clearCanvasPool(): void {
  tempCanvasPool.clear();
  fallbackEffectCaches.clear();
}

export interface EffectInput {
  readonly canvas: Canvas;
  readonly ctx: SKRSContext2D;
  readonly width: number;
  readonly height: number;
  readonly time: number;
  readonly seed: number;
  readonly session?: RenderSession;
}

export interface EffectProcessor {
  readonly name: string;
  readonly apply: (input: EffectInput, params: Record<string, unknown>) => void;
  /** Device-space margin this effect can touch; absent means unknown. */
  readonly margin?: (params: Record<string, unknown>) => Margin | null;
  readonly cost?: EffectCost;
  readonly essential?: boolean;
  readonly native?: boolean;
  readonly linear?: boolean;
}

export interface EffectDefinition {
  readonly name: string;
  readonly params: Record<string, { default: unknown; type: "number" | "color" | "boolean" | "string" }>;
  readonly process: (input: EffectInput, params: Record<string, unknown>) => void;
  /** Omitted means unknown bounds, so callers must use the full frame. */
  readonly margin?: (params: Record<string, unknown>) => Margin | null;
  readonly cost?: EffectCost;
  readonly essential?: boolean;
  readonly native?: boolean;
  readonly linear?: boolean;
}

const effectMargins = new Map<string, (params: Record<string, unknown>) => Margin | null>();

export function resolveEffectMargin(
  name: string,
  params: Record<string, unknown>,
): Margin | null {
  const margin = effectMargins.get(name);
  return margin ? margin(params) : null;
}

export function defineEffect(def: EffectDefinition): EffectProcessor {
  if (def.margin) effectMargins.set(def.name, def.margin);
  return {
    name: def.name,
    apply: def.process,
    margin: def.margin,
    cost: def.cost,
    essential: def.essential,
    native: def.native,
    linear: def.linear,
  };
}

export function createEffectInput(
  canvas: Canvas,
  ctx: SKRSContext2D,
  time: number,
  seed: number,
  session?: RenderSession,
  logicalBounds?: { readonly width: number; readonly height: number },
): EffectInput {
  return {
    canvas,
    ctx,
    width: logicalBounds ? Math.min(canvas.width, Math.max(1, logicalBounds.width)) : canvas.width,
    height: logicalBounds ? Math.min(canvas.height, Math.max(1, logicalBounds.height)) : canvas.height,
    time,
    seed,
    ...(session !== undefined ? { session } : {}),
  };
}

export function getData(input: EffectInput): Uint8ClampedArray {
  const imageData = input.ctx.getImageData(0, 0, input.width, input.height);
  return imageData.data;
}

export function putData(input: EffectInput, data: Uint8ClampedArray): void {
  const copy = new Uint8ClampedArray(data);
  const imageData = input.ctx.createImageData(input.width, input.height);
  imageData.data.set(copy);
  input.ctx.putImageData(imageData, 0, 0);
}

function getR(data: Uint8ClampedArray, idx: number): number { return data[idx]!; }
function getG(data: Uint8ClampedArray, idx: number): number { return data[idx + 1]!; }
function getB(data: Uint8ClampedArray, idx: number): number { return data[idx + 2]!; }
function getA(data: Uint8ClampedArray, idx: number): number { return data[idx + 3]!; }

function setPixel(data: Uint8ClampedArray, idx: number, r: number, g: number, b: number, a: number): void {
  if (idx + 3 < data.length) {
    data[idx] = r;
    data[idx + 1] = g;
    data[idx + 2] = b;
    data[idx + 3] = a;
  }
}

export function gaussianBlur(input: EffectInput, radius: number): void {
  const { width, height } = input;
  if (radius <= 0 || width <= 0 || height <= 0) return;

  if (effectsEngineMode !== "legacy") {
    const scale = radius >= 12 ? 4 : radius >= 2.5 ? 2 : 1;
    const targetW = Math.max(1, Math.round(width / scale));
    const targetH = Math.max(1, Math.round(height / scale));
    const tmp = getTempCanvas(targetW, targetH, "blur-tmp", input.session);
    const tmpCtx = tmp.getContext("2d");
    tmpCtx.clearRect(0, 0, targetW, targetH);
    tmpCtx.imageSmoothingEnabled = true;
    tmpCtx.filter = `blur(${radius / scale}px)`;
    tmpCtx.drawImage(input.canvas, 0, 0, width, height, 0, 0, targetW, targetH);
    tmpCtx.filter = "none";
    input.ctx.save();
    input.ctx.imageSmoothingEnabled = true;
    input.ctx.globalCompositeOperation = "copy";
    input.ctx.drawImage(tmp, 0, 0, width, height);
    input.ctx.restore();
    return;
  }

  if (radius <= 60 && width > 0 && height > 0) {
    const tmp = getTempCanvas(width, height, "blur-legacy", input.session);
    const tmpCtx = tmp.getContext("2d");
    tmpCtx.clearRect(0, 0, width, height);
    tmpCtx.filter = `blur(${radius}px)`;
    tmpCtx.drawImage(input.canvas, 0, 0);
    tmpCtx.filter = "none";
    input.ctx.drawImage(tmp, 0, 0);
    return;
  }

  const data = getData(input);
  const temp = new Uint8ClampedArray(data.length);
  const sigma = radius / 3;
  const kernelSize = Math.ceil(radius * 2) | 1;
  const half = Math.floor(kernelSize / 2);
  const weights = new Float32Array(kernelSize);
  let sum = 0;
  for (let i = 0; i < kernelSize; i++) {
    const x = i - half;
    weights[i] = Math.exp(-(x * x) / (2 * sigma * sigma));
    sum += weights[i]!;
  }
  for (let i = 0; i < kernelSize; i++) weights[i]! /= sum;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let k = 0; k < kernelSize; k++) {
        const xi = Math.max(0, Math.min(width - 1, x + k - half));
        const idx = (y * width + xi) * 4;
        r += getR(data, idx) * weights[k]!;
        g += getG(data, idx) * weights[k]!;
        b += getB(data, idx) * weights[k]!;
        a += getA(data, idx) * weights[k]!;
      }
      const idx = (y * width + x) * 4;
      setPixel(temp, idx, r, g, b, a);
    }
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let k = 0; k < kernelSize; k++) {
        const yi = Math.max(0, Math.min(height - 1, y + k - half));
        const idx = (yi * width + x) * 4;
        r += getR(temp, idx) * weights[k]!;
        g += getG(temp, idx) * weights[k]!;
        b += getB(temp, idx) * weights[k]!;
        a += getA(temp, idx) * weights[k]!;
      }
      const idx = (y * width + x) * 4;
      setPixel(data, idx, r, g, b, a);
    }
  }
  putData(input, data);
}

export function brightness(input: EffectInput, amount: number): void {
  withFramePixels(input, (data) => kernelBrightness(data, amount));
}

export function contrast(input: EffectInput, amount: number): void {
  withFramePixels(input, (data) => kernelContrast(data, amount));
}

export function saturation(input: EffectInput, amount: number): void {
  withFramePixels(input, (data) => kernelSaturation(data, amount));
}

export function hueRotate(input: EffectInput, degrees: number): void {
  withFramePixels(input, (data) => kernelHueRotate(data, degrees));
}

export function noise(input: EffectInput, amount: number): void {
  withFramePixels(input, (data) => kernelNoise(data, input.seed, amount));
}

export const BUILTIN_EFFECTS: EffectProcessor[] = [
  defineEffect({
    name: "blur",
    cost: "medium",
    native: true,
    params: { radius: { default: 5, type: "number" } },
    process: (input, params) => gaussianBlur(input, params.radius as number),
  }),
  defineEffect({
    name: "brightness",
    cost: "light",
    native: false,
    params: { amount: { default: 0, type: "number" } },
    process: (input, params) => brightness(input, params.amount as number),
  }),
  defineEffect({
    name: "contrast",
    cost: "light",
    native: false,
    params: { amount: { default: 0, type: "number" } },
    process: (input, params) => contrast(input, params.amount as number),
  }),
  defineEffect({
    name: "saturation",
    cost: "light",
    native: false,
    params: { amount: { default: 1, type: "number" } },
    process: (input, params) => saturation(input, params.amount as number),
  }),
  defineEffect({
    name: "hue-rotate",
    cost: "light",
    native: false,
    params: { degrees: { default: 0, type: "number" } },
    process: (input, params) => hueRotate(input, params.degrees as number),
  }),
  defineEffect({
    name: "noise",
    cost: "medium",
    native: false,
    params: { amount: { default: 0.1, type: "number" } },
    process: (input, params) => noise(input, params.amount as number),
  }),
];
