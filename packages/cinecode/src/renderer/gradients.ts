import { createCanvas, type Canvas, type SKRSContext2D } from "@napi-rs/canvas";
import { LruCache } from "../shared/lru-cache.js";
import { parseColor } from "../shared/color.js";
import type { Rgba } from "./color/index.js";

export interface MeshAnchor {
  readonly x: number;
  readonly y: number;
  readonly color: string;
}

export interface MeshSample {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

interface ResolvedAnchor {
  readonly x: number;
  readonly y: number;
  readonly color: Rgba;
}

function blendAnchors(x: number, y: number, anchors: readonly ResolvedAnchor[], spreadSq: number): MeshSample {
  let totalWeight = 0;
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 0;
  for (const anchor of anchors) {
    const dx = x - anchor.x;
    const dy = y - anchor.y;
    const weight = Math.exp(-(dx * dx + dy * dy) / spreadSq);
    r += anchor.color.r * weight;
    g += anchor.color.g * weight;
    b += anchor.color.b * weight;
    a += anchor.color.a * 255 * weight;
    totalWeight += weight;
  }
  if (totalWeight === 0) return { r: 0, g: 0, b: 0, a: 0 };
  return {
    r: Math.round(r / totalWeight),
    g: Math.round(g / totalWeight),
    b: Math.round(b / totalWeight),
    a: Math.round(a / totalWeight),
  };
}

function resolveAnchors(anchors: readonly MeshAnchor[], width: number, height: number): ResolvedAnchor[] {
  return anchors.map((anchor) => ({
    x: anchor.x * width,
    y: anchor.y * height,
    color: parseColor(anchor.color),
  }));
}

export function sampleMeshGradient(
  x: number,
  y: number,
  anchors: readonly MeshAnchor[],
  width: number,
  height: number,
): MeshSample {
  const spread = Math.max(width, height) * 0.3;
  return blendAnchors(x, y, resolveAnchors(anchors, width, height), spread * spread);
}

export function generateMeshGradient(
  width: number,
  height: number,
  anchors: readonly MeshAnchor[],
): MeshSample[] {
  const samples = new Array<MeshSample>(width * height);
  const resolved = resolveAnchors(anchors, width, height);
  const spread = Math.max(width, height) * 0.3;
  const spreadSq = spread * spread;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      samples[y * width + x] = blendAnchors(x, y, resolved, spreadSq);
    }
  }
  return samples;
}

const meshCanvasCache = new LruCache<string, Canvas>({ maxEntries: 16 });

export function hashAnchors(anchors: readonly MeshAnchor[], width: number, height: number): string {
  const sorted = [...anchors].sort((a, b) => a.x - b.x || a.y - b.y || a.color.localeCompare(b.color));
  return `${width}x${height}:${JSON.stringify(sorted)}`;
}

function samplesToCanvas(samples: readonly MeshSample[], width: number, height: number): Canvas {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  const imageData = ctx.createImageData(width, height);
  const data = imageData.data;
  for (let i = 0; i < samples.length; i += 1) {
    const sample = samples[i]!;
    data[i * 4] = sample.r;
    data[i * 4 + 1] = sample.g;
    data[i * 4 + 2] = sample.b;
    data[i * 4 + 3] = sample.a;
  }
  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

export function getCachedMeshCanvas(width: number, height: number, anchors: readonly MeshAnchor[]): Canvas {
  const key = hashAnchors(anchors, width, height);
  const cached = meshCanvasCache.get(key);
  if (cached) return cached;
  const canvas = samplesToCanvas(generateMeshGradient(width, height, anchors), width, height);
  meshCanvasCache.set(key, canvas);
  return canvas;
}

export function drawMeshGradient(ctx: SKRSContext2D, width: number, height: number, anchors: readonly MeshAnchor[]): void {
  ctx.drawImage(getCachedMeshCanvas(width, height, anchors), 0, 0, width, height);
}

export function generateRegularAnchors(cols: number, rows: number, baseColors: readonly string[]): MeshAnchor[] {
  const anchors: MeshAnchor[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const x = cols === 1 ? 0.5 : col / (cols - 1);
      const y = rows === 1 ? 0.5 : row / (rows - 1);
      anchors.push({ x, y, color: baseColors[(row * cols + col) % baseColors.length]! });
    }
  }
  return anchors;
}
