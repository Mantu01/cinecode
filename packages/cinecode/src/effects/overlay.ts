import { createCanvas, loadImage, type Canvas, type SKRSContext2D } from "@napi-rs/canvas";
import { readdir, stat } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import type { EffectInput, EffectProcessor } from "./engine.js";
import { defineEffect, getSessionEffectCache, getTempCanvas } from "./engine.js";
import type { RenderSession } from "../renderer/session-types.js";
import { uniformMargin } from "../renderer/bounds/types.js";
import { noise2d } from "../core/random/index.js";
import { recordDegradation } from "../errors/degradations.js";

export type OverlayBlendMode = "screen" | "add" | "multiply" | "overlay" | "soft-light" | "color-dodge" | "lighten" | "darken";

export interface OverlayParams {
  readonly source?: string;
  readonly blendMode?: OverlayBlendMode;
  readonly opacity?: number;
  readonly position?: { readonly x: number; readonly y: number };
  readonly scale?: number;
  readonly rotation?: number;
  readonly animate?: boolean;
  readonly fps?: number;
  readonly frameOffset?: number;
  readonly seed?: number;
}

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".avif", ".bmp"]);

const fallbackOverlayCache = new Map<string, Canvas[]>();
const fallbackWarnedSources = new Set<string>();

function getOverlayMap(session?: RenderSession): Map<string, Canvas[]> {
  return session
    ? getSessionEffectCache(session, "overlay-frames", () => new Map<string, Canvas[]>())
    : fallbackOverlayCache;
}

function getWarnedSet(session?: RenderSession): Set<string> {
  return session
    ? getSessionEffectCache(session, "overlay-warned", () => new Set<string>())
    : fallbackWarnedSources;
}

export function clearOverlayCache(session?: RenderSession): void {
  getOverlayMap(session).clear();
  getWarnedSet(session).clear();
}

export async function preloadOverlay(source: string, session?: RenderSession): Promise<readonly Canvas[]> {
  const cache = getOverlayMap(session);
  const cached = cache.get(source);
  if (cached) return cached;
  const absolute = resolve(source);
  const info = await stat(absolute);
  const files = info.isDirectory()
    ? (await readdir(absolute))
        .filter((file) => IMAGE_EXTENSIONS.has(extname(file).toLowerCase()))
        .sort()
        .map((file) => join(absolute, file))
    : [absolute];
  const canvases: Canvas[] = [];
  for (const file of files) {
    const image = await loadImage(file);
    const canvas = createCanvas(image.width, image.height);
    canvas.getContext("2d").drawImage(image, 0, 0);
    canvases.push(canvas);
  }
  cache.set(source, canvases);
  return canvases;
}

export function registerOverlayFrames(source: string, frames: readonly Canvas[], session?: RenderSession): void {
  getOverlayMap(session).set(source, [...frames]);
}

function createProceduralOverlay(
  kind: string,
  width: number,
  height: number,
  time: number,
  seed: number,
  session?: RenderSession,
): Canvas {
  const canvas = getTempCanvas(width, height, `overlay-proc:${kind}`, session);
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, width, height);
  if (kind.includes("streak")) {
    const gradient = ctx.createLinearGradient(0, height * 0.3, width, height * 0.7);
    gradient.addColorStop(0, "rgba(255, 140, 60, 0)");
    gradient.addColorStop(0.45, "rgba(255, 170, 90, 0.55)");
    gradient.addColorStop(0.55, "rgba(120, 190, 255, 0.45)");
    gradient.addColorStop(1, "rgba(80, 120, 255, 0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    return canvas;
  }
  for (let spot = 0; spot < 4; spot += 1) {
    const drift = noise2d(seed + spot * 17, time * 0.3 + spot, spot * 1.7);
    const centerX = width * (0.2 + 0.6 * ((spot + 1) / 5)) + drift * width * 0.1;
    const centerY = height * (0.25 + 0.5 * noise2d(seed + spot * 31, time * 0.2, spot));
    const radius = Math.max(width, height) * (0.25 + 0.3 * ((spot % 3) + 1) / 3);
    const gradient = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, radius);
    const palette = ["255, 215, 0", "255, 140, 0", "255, 20, 147", "255, 107, 107"];
    gradient.addColorStop(0, `rgba(${palette[spot % palette.length]}, 0.5)`);
    gradient.addColorStop(1, `rgba(${palette[spot % palette.length]}, 0)`);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  }
  return canvas;
}

function resolveSourceCanvas(
  input: EffectInput,
  params: OverlayParams,
): Canvas | null {
  const source = params.source;
  if (!source) return null;
  if (source.startsWith("procedural")) {
    const kind = source.includes(":") ? source.split(":")[1] ?? "glow" : "glow";
    return createProceduralOverlay(kind, input.width, input.height, input.time, params.seed ?? input.seed, input.session);
  }
  const frames = getOverlayMap(input.session).get(source) ?? fallbackOverlayCache.get(source);
  if (!frames || frames.length === 0) {
    const warned = getWarnedSet(input.session);
    if (!warned.has(source)) {
      warned.add(source);
      recordDegradation({
        code: "CC6101",
        what: "overlay source not preloaded",
        reason: `Overlay source not preloaded: ${source}`,
        instead: "call preloadOverlay() before rendering; overlay skipped",
      });
    }
    return null;
  }
  const animate = params.animate ?? true;
  const fps = Math.max(1, params.fps ?? 30);
  const frameIndex = animate
    ? Math.floor(input.time * fps + (params.frameOffset ?? 0)) % frames.length
    : 0;
  return frames[frameIndex] ?? frames[0] ?? null;
}

function mapBlendMode(mode: OverlayBlendMode): SKRSContext2D["globalCompositeOperation"] {
  switch (mode) {
    case "add":
      return "lighter";
    case "multiply":
    case "overlay":
    case "soft-light":
    case "color-dodge":
    case "lighten":
    case "darken":
    case "screen":
      return mode;
  }
}

export function blendOverlayCanvas(
  input: EffectInput,
  source: Canvas,
  mode: OverlayBlendMode = "screen",
  opacity = 0.5,
  position?: { readonly x: number; readonly y: number },
  scale = 1,
  rotationDegrees = 0,
): void {
  const clampedOpacity = Math.max(0, Math.min(1, opacity));
  if (clampedOpacity <= 0 || input.width <= 0 || input.height <= 0) return;
  const rotation = (rotationDegrees * Math.PI) / 180;
  const offsetX = (position?.x ?? 0) * input.width;
  const offsetY = (position?.y ?? 0) * input.height;
  input.ctx.save();
  input.ctx.globalCompositeOperation = mapBlendMode(mode);
  input.ctx.globalAlpha = clampedOpacity;
  input.ctx.translate(input.width / 2 + offsetX, input.height / 2 + offsetY);
  input.ctx.rotate(rotation);
  input.ctx.drawImage(source, (-input.width * scale) / 2, (-input.height * scale) / 2, input.width * scale, input.height * scale);
  input.ctx.restore();
}

export function applyOverlay(input: EffectInput, params: OverlayParams, frames?: readonly Canvas[]): void {
  const source = frames && frames.length > 0
    ? frames[Math.floor(input.time * Math.max(1, params.fps ?? 30)) % frames.length]
    : resolveSourceCanvas(input, params);
  if (!source) return;
  blendOverlayCanvas(
    input,
    source,
    params.blendMode ?? "screen",
    params.opacity ?? 0.5,
    params.position,
    params.scale ?? 1,
    params.rotation ?? 0,
  );
}

export const overlayEffect: EffectProcessor = defineEffect({
  name: "overlay",
  cost: "light",
  native: true,
  margin: () => uniformMargin(0),
  params: {
    source: { default: "", type: "string" },
    blendMode: { default: "screen", type: "string" },
    opacity: { default: 0.5, type: "number" },
    scale: { default: 1, type: "number" },
    rotation: { default: 0, type: "number" },
    animate: { default: true, type: "boolean" },
    fps: { default: 30, type: "number" },
  },
  process: (input, params) => {
    applyOverlay(input, {
      source: params.source as string | undefined,
      blendMode: params.blendMode as OverlayBlendMode | undefined,
      opacity: params.opacity as number | undefined,
      scale: params.scale as number | undefined,
      rotation: params.rotation as number | undefined,
      animate: params.animate as boolean | undefined,
      fps: params.fps as number | undefined,
      position: params.position as { x: number; y: number } | undefined,
      seed: params.seed as number | undefined,
    });
  },
});

