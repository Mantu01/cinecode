import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import v8 from "node:v8";
import { runInNewContext } from "node:vm";
import { Canvas } from "@napi-rs/canvas";
import type { Composition, VisualClip } from "../../../dist/esm/core/types/index.js";
import { compositionConversion } from "../../../dist/esm/core/time/index.js";
import { serializeComposition } from "../../../dist/esm/core/clips/serialize.js";
import { createRenderSession, type RenderSession } from "../../../dist/esm/renderer/session.js";
import type { RenderContext } from "../../../dist/esm/renderer/engine-types.js";
import { drawClip } from "../../../dist/esm/renderer/clip-dispatch.js";
import { measureClipBounds } from "../../../dist/esm/renderer/bounds/index.js";
import { loadCachedImage } from "../../../dist/esm/renderer/video-cache.js";
import { generateClip, VISUAL_CLIP_TYPES, type FuzzAssets } from "../../helpers/clip-fuzz.ts";

const WIDTH = 640;
const HEIGHT = 360;
const FPS = 30;
const TOLERANCE = 1;
const CASES = Number(process.env.FUZZ_CASES ?? 500);
const TIGHTNESS_FLOOR: Readonly<Record<string, number>> = { shape: 0.4, text: 0.4, image: 0.4 };

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const tightness = new Map<string, number[]>();
const unknownCounts = new Map<string, number>();

let dir = "";
let assets: FuzzAssets = {};
let session: RenderSession;
let composition: Composition;

function fixture(): Composition {
  return {
    name: "bounds-oracle",
    width: WIDTH,
    height: HEIGHT,
    fps: FPS,
    background: "transparent",
    audio: {},
    rootTimeline: {
      tracks: [
        { name: "main", kind: "visual", clips: [] },
        { name: "fuzz-audio", kind: "audio", clips: [] },
      ],
    },
  } as Composition;
}

function contextFor(clip: VisualClip): RenderContext {
  return {
    composition: fixtureWith(clip),
    conversion: compositionConversion(composition),
    frame: 0,
    time: 0,
    seed: 7,
    width: WIDTH,
    height: HEIGHT,
    background: "transparent",
    flatten: false,
    session,
  };
}

function fixtureWith(clip: VisualClip): Composition {
  const base = fixture();
  return {
    ...base,
    rootTimeline: {
      tracks: [{ name: "main", kind: "visual", clips: [clip] }, ...base.rootTimeline.tracks.slice(1)],
    },
  } as Composition;
}

function pixels(canvas: Canvas): Uint8ClampedArray {
  // Note: rasterisation is deferred; this readback is what forces the draw
  return canvas.getContext("2d").getImageData(0, 0, WIDTH, HEIGHT).data;
}

function actualBox(data: Uint8ClampedArray): Box | null {
  let minX = WIDTH;
  let minY = HEIGHT;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      if (data[(y * WIDTH + x) * 4 + 3]! < 1) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

function contained(actual: Box, measured: Box): boolean {
  return (
    actual.x >= measured.x - TOLERANCE &&
    actual.y >= measured.y - TOLERANCE &&
    actual.x + actual.width <= measured.x + measured.width + TOLERANCE &&
    actual.y + actual.height <= measured.y + measured.height + TOLERANCE
  );
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function reproducer(clip: VisualClip): string {
  return serializeComposition(fixtureWith(clip), true);
}

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "cinecode-bounds-"));
  const imagePath = join(dir, "image.png");
  const image = new Canvas(64, 40);
  const imageCtx = image.getContext("2d");
  imageCtx.fillStyle = "#ff3322";
  imageCtx.fillRect(0, 0, 64, 40);
  writeFileSync(imagePath, image.toBuffer("image/png"));
  const subtitlePath = join(dir, "subs.vtt");
  writeFileSync(subtitlePath, "WEBVTT\n\n00:00:00.000 --> 00:00:10.000\nGuard me\n");
  assets = { imageSrc: imagePath, subtitleSrc: subtitlePath };
  session = createRenderSession();
  composition = fixture();
  await loadCachedImage(imagePath, session);
});

after(() => {
  session?.dispose();
  if (dir) rmSync(dir, { recursive: true, force: true });
  const summary = [...tightness.entries()]
    .map(([type, values]) => `${type}=${median(values).toFixed(3)} (${values.length})`)
    .join(" ");
  console.log(`bounds-oracle tightness medians: ${summary}`);
  const unknown = [...unknownCounts.entries()].map(([type, count]) => `${type}=${count}`).join(" ");
  console.log(`bounds-oracle unknown counts: ${unknown}`);
});

for (const type of VISUAL_CLIP_TYPES) {
  test(`bounds oracle: ${type}`, { timeout: CASES > 1000 ? 180_000 : 60_000 }, async () => {
    let measuredCount = 0;
    let nullCount = 0;
    const values = tightness.get(type) ?? [];
    // Note: one canvas is reused because nightly volume would exhaust native memory
    const canvas = new Canvas(WIDTH, HEIGHT);
    const ctx = canvas.getContext("2d");
    const gcFn = ((): (() => void) | undefined => {
      const existing = (globalThis as { gc?: () => void }).gc;
      if (existing) return existing;
      v8.setFlagsFromString("--expose-gc");
      return runInNewContext("gc") as (() => void) | undefined;
    })();
    const release = (): void => {
      if (gcFn) gcFn();
    };

    for (let index = 0; index < CASES; index += 1) {
      const clip = generateClip(type, 1000 + index, assets) as VisualClip;
      const active = { ...clip, start: 0, duration: 1 } as VisualClip;
      const measured = measureClipBounds(active, {
        width: WIDTH,
        height: HEIGHT,
        frame: 0,
        time: 0,
        session,
        composition: fixtureWith(active),
      });
      if (measured === null) {
        nullCount += 1;
        continue;
      }
      measuredCount += 1;

      ctx.clearRect(0, 0, WIDTH, HEIGHT);
      try {
        await drawClip(ctx, active, contextFor(active), 7);
      // Note: handled: null-measured asset types are counted, not drawn
      } catch (error) {
        throw new Error(
          `${type} bounds known but draw failed: ${error instanceof Error ? error.message : String(error)}\n${reproducer(active)}`,
          { cause: error },
        );
      }
      const box = actualBox(pixels(canvas));
      if (index % 50 === 49) release();
      if (index % 250 === 249) await new Promise<void>((resolve) => setImmediate(resolve));
      if (box === null) continue;
      if (!contained(box, measured)) {
        throw new Error(
          `${type} escaped measured bounds\nactual=${JSON.stringify(box)}\nmeasured=${JSON.stringify(measured)}\n${reproducer(active)}`,
        );
      }
      if (measured.width > 0 && measured.height > 0) {
        values.push((box.width * box.height) / (measured.width * measured.height));
      }
    }
    release();

    tightness.set(type, values);
    unknownCounts.set(type, nullCount);
    if (measuredCount === 0) return;
    const floor = TIGHTNESS_FLOOR[type];
    if (floor !== undefined) {
      assert.ok(
        median(values) >= floor,
        `${type} median tightness ${median(values).toFixed(3)} below ${floor}`,
      );
    }
  });
}
