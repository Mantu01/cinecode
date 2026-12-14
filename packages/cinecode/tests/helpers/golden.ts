import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { Canvas, loadImage } from "@napi-rs/canvas";
import type { RenderResult } from "../../dist/esm/renderer/engine-types.js";

const TESTS_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const GOLDEN_DIR = join(TESTS_ROOT, "golden");
const FAILURE_DIR = join(tmpdir(), "cinecode-golden-failures");
const CHANGELOG_PATH = join(GOLDEN_DIR, "CHANGELOG.md");

export type GoldenFrameInput = Canvas | RenderResult | Buffer | Uint8Array;

export interface GoldenMatchOptions {
  /** Maximum per-channel integer delta (0-255) allowed before a pixel counts as different. */
  readonly maxLevelDiff?: number;
  /** Maximum fraction of pixels allowed to exceed `maxLevelDiff` (default: 0). */
  readonly maxDiffPixelRatio?: number;
}

interface DecodedRgba {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
  readonly png: Buffer;
}

function sanitizeGoldenName(name: string): string {
  const cleaned = name.replace(/\.png$/i, "");
  if (cleaned.length === 0 || cleaned.includes("..") || cleaned.startsWith("/") || cleaned.startsWith("\\")) {
    throw new RangeError(`Invalid golden frame name: ${name}`);
  }
  return cleaned;
}

function isCanvas(value: unknown): value is Canvas {
  return typeof value === "object" && value !== null && "getContext" in value && "encode" in value;
}

function isRenderResult(value: unknown): value is RenderResult {
  return typeof value === "object" && value !== null && "canvas" in value && isCanvas((value as RenderResult).canvas);
}

async function decodePngBuffer(png: Buffer): Promise<DecodedRgba> {
  const image = await loadImage(png);
  const canvas = new Canvas(image.width, image.height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0);
  return {
    width: image.width,
    height: image.height,
    data: ctx.getImageData(0, 0, image.width, image.height).data,
    png,
  };
}

async function normalizeFrameInput(frame: GoldenFrameInput): Promise<DecodedRgba> {
  if (isRenderResult(frame)) {
    return normalizeFrameInput(frame.canvas);
  }
  if (isCanvas(frame)) {
    const data = frame.getContext("2d").getImageData(0, 0, frame.width, frame.height).data;
    const png = await frame.encode("png");
    return { width: frame.width, height: frame.height, data, png };
  }
  return decodePngBuffer(Buffer.isBuffer(frame) ? frame : Buffer.from(frame));
}

function buildDiffPng(actual: DecodedRgba, golden: DecodedRgba, maxLevelDiff: number): Promise<Buffer> {
  const width = Math.max(actual.width, golden.width);
  const height = Math.max(actual.height, golden.height);
  const canvas = new Canvas(width, height);
  const ctx = canvas.getContext("2d");
  const out = ctx.createImageData(width, height);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dst = (y * width + x) * 4;
      const inActual = x < actual.width && y < actual.height;
      const inGolden = x < golden.width && y < golden.height;
      if (!inActual || !inGolden) {
        out.data[dst] = 255;
        out.data[dst + 1] = 0;
        out.data[dst + 2] = 0;
        out.data[dst + 3] = 255;
        continue;
      }
      const aOff = (y * actual.width + x) * 4;
      const gOff = (y * golden.width + x) * 4;
      const delta = Math.max(
        Math.abs(actual.data[aOff]! - golden.data[gOff]!),
        Math.abs(actual.data[aOff + 1]! - golden.data[gOff + 1]!),
        Math.abs(actual.data[aOff + 2]! - golden.data[gOff + 2]!),
        Math.abs(actual.data[aOff + 3]! - golden.data[gOff + 3]!),
      );
      if (delta > maxLevelDiff) {
        out.data[dst] = 255;
        out.data[dst + 1] = 0;
        out.data[dst + 2] = 255;
        out.data[dst + 3] = 255;
      } else {
        out.data[dst] = Math.round(actual.data[aOff]! * 0.25);
        out.data[dst + 1] = Math.round(actual.data[aOff + 1]! * 0.25);
        out.data[dst + 2] = Math.round(actual.data[aOff + 2]! * 0.25);
        out.data[dst + 3] = 255;
      }
    }
  }
  ctx.putImageData(out, 0, 0);
  return canvas.encode("png");
}

async function writeFailureArtifacts(name: string, actual: DecodedRgba, golden: DecodedRgba, maxLevelDiff: number): Promise<void> {
  const actualPath = join(FAILURE_DIR, `${name}.actual.png`);
  const diffPath = join(FAILURE_DIR, `${name}.diff.png`);
  await mkdir(dirname(actualPath), { recursive: true });
  await mkdir(dirname(diffPath), { recursive: true });
  await writeFile(actualPath, actual.png);
  await writeFile(diffPath, await buildDiffPng(actual, golden, maxLevelDiff));
}

async function recordGoldenUpdate(name: string, goldenPath: string, actual: DecodedRgba): Promise<void> {
  const note = process.env.GOLDEN_NOTE?.trim();
  if (!note) {
    throw new Error(`UPDATE_GOLDENS=1 requires GOLDEN_NOTE="reason" (updating "${name}")`);
  }
  await mkdir(dirname(goldenPath), { recursive: true });
  await writeFile(goldenPath, actual.png);
  if (!existsSync(CHANGELOG_PATH)) {
    await writeFile(CHANGELOG_PATH, "# Golden Frame Changelog\n\n");
  }
  await appendFile(CHANGELOG_PATH, `- ${name}: ${note}\n`);
}

/** Asserts that `frame` matches `packages/cinecode/tests/golden/<name>.png` within tolerances. */
export async function expectFrameMatchesGolden(
  t: TestContext,
  name: string,
  frame: GoldenFrameInput,
  options: GoldenMatchOptions = {},
): Promise<void> {
  const cleanName = sanitizeGoldenName(name);
  const maxLevelDiff = options.maxLevelDiff ?? 0;
  const maxDiffPixelRatio = options.maxDiffPixelRatio ?? 0;
  const goldenPath = join(GOLDEN_DIR, `${cleanName}.png`);
  const actual = await normalizeFrameInput(frame);

  if (process.env.UPDATE_GOLDENS === "1") {
    await recordGoldenUpdate(cleanName, goldenPath, actual);
    return;
  }

  if (!existsSync(goldenPath)) {
    await mkdir(dirname(join(FAILURE_DIR, `${cleanName}.actual.png`)), { recursive: true });
    await writeFile(join(FAILURE_DIR, `${cleanName}.actual.png`), actual.png);
    assert.fail(`Missing golden file: ${goldenPath}. Re-run with UPDATE_GOLDENS=1 GOLDEN_NOTE="reason".`);
  }

  const golden = await decodePngBuffer(await readFile(goldenPath));
  if (actual.width !== golden.width || actual.height !== golden.height) {
    await writeFailureArtifacts(cleanName, actual, golden, maxLevelDiff);
    t.diagnostic(`Golden mismatch [${cleanName}]: size ${actual.width}x${actual.height} !== ${golden.width}x${golden.height}`);
    assert.fail(`Golden frame "${cleanName}" dimension mismatch: actual ${actual.width}x${actual.height}, expected ${golden.width}x${golden.height}`);
  }

  const totalPixels = golden.width * golden.height;
  let diffPixels = 0;
  let observedMaxDiff = 0;

  for (let i = 0; i < actual.data.length; i += 4) {
    const delta = Math.max(
      Math.abs(actual.data[i]! - golden.data[i]!),
      Math.abs(actual.data[i + 1]! - golden.data[i + 1]!),
      Math.abs(actual.data[i + 2]! - golden.data[i + 2]!),
      Math.abs(actual.data[i + 3]! - golden.data[i + 3]!),
    );
    if (delta > observedMaxDiff) observedMaxDiff = delta;
    if (delta > maxLevelDiff) diffPixels += 1;
  }

  const diffPixelRatio = totalPixels > 0 ? diffPixels / totalPixels : 0;
  if (diffPixels > 0 && diffPixelRatio > maxDiffPixelRatio) {
    await writeFailureArtifacts(cleanName, actual, golden, maxLevelDiff);
    const metrics = `diffPixels=${diffPixels}/${totalPixels} (${diffPixelRatio.toFixed(6)}), observedMaxDiff=${observedMaxDiff}, allowedMaxDiff=${maxLevelDiff}, allowedRatio=${maxDiffPixelRatio}`;
    t.diagnostic(`Golden mismatch [${cleanName}]: ${metrics}`);
    assert.fail(`Golden frame "${cleanName}" mismatch: ${metrics}`);
  }
}
