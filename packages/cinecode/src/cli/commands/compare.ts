import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { Canvas, ImageData } from "@napi-rs/canvas";
import type { Composition } from "../../core/types/index.js";
import { createError, ErrorCode } from "../../errors/index.js";
import { registerProjectFonts } from "../../renderer/text/fonts.js";
import { assertWriteBoundary, type PreflightContext } from "../gate/preflight-types.js";
import { colorEnabled } from "../../observability/invocation-context.js";
import { UsageError } from "../shared/usage-error.js";
import { runReport } from "../output/run-report.js";
import { renderTable, sectionHeader, statusPill } from "../output/table.js";
import { selectComposition } from "../resolve/composition-loader.js";
import { createProjectResolver } from "../resolve/project-resolver.js";
import { createChunks, createWorkerManager, type WorkerResult } from "../../pipeline/workers.js";
import { comparePixels } from "../../shared/pixel-compare.js";

export interface FrameComparison {
  readonly frame: number;
  readonly differingPixels: number;
  readonly averageDifference: number;
}

export interface ComparisonResult {
  readonly frames: readonly FrameComparison[];
  readonly averageDifference: number;
  readonly maxDifference: number;
  readonly worstFrames: readonly number[];
}

interface RenderedComposition {
  readonly frames: Map<number, Buffer>;
  readonly cacheDir: string;
}

async function renderFrames(
  composition: Composition,
  frameCount: number,
  seed: number,
  cacheDir: string,
  concurrency: number,
  projectRoot: string,
  mediaDir: string,
): Promise<RenderedComposition> {
  const manager = createWorkerManager({
    concurrency: Math.max(1, Math.min(concurrency, frameCount)),
    composition,
    seed,
    cacheDir,
    projectRoot,
    mediaDir,
  });
  try {
    const chunks = createChunks(frameCount, Math.max(1, Math.ceil(frameCount / Math.max(1, concurrency))));
    const results = await manager.processChunks(chunks);
    const frames = new Map<number, Buffer>();
    for (const result of results as WorkerResult[]) {
      for (const frame of result.frames) frames.set(frame.index, Buffer.from(frame.buffer));
    }
    return { frames, cacheDir };
  } finally {
    await manager.terminate();
  }
}

function frameCanvas(buffer: Buffer, width: number, height: number): Canvas {
  const canvas = new Canvas(width, height);
  canvas.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(buffer.buffer, buffer.byteOffset, buffer.byteLength), width, height), 0, 0);
  return canvas;
}

export async function compareCompositions(
  pathA: string,
  pathB: string,
  options: {
    frames?: number;
    seed?: number;
    diffOutput?: string;
    root?: string;
    config?: string;
    compositionA?: string;
    compositionB?: string;
    concurrency?: number;
    context?: PreflightContext;
  },
): Promise<ComparisonResult> {
  const resA = await createProjectResolver({ root: options.root, config: options.config, file: pathA }).resolve();
  const resB = await createProjectResolver({ root: options.root, config: options.config, file: pathB }).resolve();

  let resolvedDiff: string | undefined;
  if (options.diffOutput) {
    resolvedDiff = resolve(options.context?.root ?? resA.root, options.diffOutput);
    if (options.context) {
      options.context.checkWriteBoundary(resolvedDiff);
    } else {
      assertWriteBoundary(resolvedDiff, resA.context.roots.output, resA.context.roots.cache, [], resA.context.roots.source);
    }
  }

  for (const res of [resA, resB]) {
    const fontResult = registerProjectFonts(res.config.fonts, {
      projectRoot: res.root,
      mediaDir: res.config.mediaDir ?? "media",
    });
    if (fontResult.errors.length > 0) {
      const font = fontResult.errors[0]!;
      throw createError(
        ErrorCode.CC3006,
        { family: font.family, missing: font.message || "font file unavailable" },
        { location: { file: font.path }, fixHint: "Fix the font entry path or place a supported font inside the media root." },
      );
    }
    for (const warn of fontResult.warnings) {
      runReport.warn(ErrorCode.CC3006, warn.message ?? `Font warning for '${warn.family}'`, warn.path);
    }
  }

  const compositionA = selectComposition([...resA.compositions], options.compositionA);
  const compositionB = selectComposition([...resB.compositions], options.compositionB);
  if (compositionA.width !== compositionB.width || compositionA.height !== compositionB.height) {
    throw createError(ErrorCode.CC1012, {
      reason: `Cannot compare compositions with different dimensions: ${compositionA.width}x${compositionA.height} vs ${compositionB.width}x${compositionB.height}`,
    });
  }
  const frameCount = Math.max(1, options.frames ?? 10);
  const seed = options.seed ?? 42;
  const concurrency = options.concurrency ?? 4;

  const [left, right] = await Promise.all([
    renderFrames(compositionA, frameCount, seed, resA.context.roots.cache, concurrency, resA.root, resA.config.mediaDir ?? "media"),
    renderFrames(compositionB, frameCount, seed, resB.context.roots.cache, concurrency, resB.root, resB.config.mediaDir ?? "media"),
  ]);

  const frames: FrameComparison[] = [];
  for (let frame = 0; frame < frameCount; frame += 1) {
    const leftBuffer = left.frames.get(frame);
    const rightBuffer = right.frames.get(frame);
    if (!leftBuffer || !rightBuffer) throw new UsageError(`Frame ${frame} was not produced by both compositions.`);
    const stats = comparePixels(leftBuffer, rightBuffer, { width: compositionA.width, height: compositionA.height }, { threshold: 3, thresholdMetric: "mean" });
    frames.push({ frame, differingPixels: stats.differingPixels, averageDifference: stats.meanDelta });
  }

  if (resolvedDiff) {
    const worst = frames.reduce((max, entry) => (entry.averageDifference > max.averageDifference ? entry : max));
    const leftBuffer = left.frames.get(worst.frame)!;
    const rightBuffer = right.frames.get(worst.frame)!;
    const leftCanvas = frameCanvas(leftBuffer, compositionA.width, compositionA.height);
    const rightCanvas = frameCanvas(rightBuffer, compositionB.width, compositionB.height);
    const canvas = new Canvas(leftCanvas.width + rightCanvas.width, Math.max(leftCanvas.height, rightCanvas.height));
    const ctx = canvas.getContext("2d");
    ctx.drawImage(leftCanvas, 0, 0);
    ctx.drawImage(rightCanvas, leftCanvas.width, 0);
    await mkdir(dirname(resolvedDiff), { recursive: true });
    await writeFile(resolvedDiff, await canvas.encode("png"));
  }

  const average = frames.reduce((sum, entry) => sum + entry.averageDifference, 0) / frames.length;
  const max = frames.reduce((value, entry) => Math.max(value, entry.averageDifference), 0);
  const worstFrames = [...frames].sort((leftEntry, rightEntry) => rightEntry.averageDifference - leftEntry.averageDifference).slice(0, 5).map((entry) => entry.frame);
  return { frames, averageDifference: average, maxDifference: max, worstFrames };
}

export async function compareCommand(
  a: string,
  b: string,
  options: { frames?: number; seed?: number; diff?: string; compositionA?: string; compositionB?: string; root?: string; config?: string; failOnDifference?: boolean; concurrency?: number } = {},
  context?: PreflightContext,
): Promise<void> {
  const result = await compareCompositions(a, b, {
    frames: options.frames ?? 10,
    seed: options.seed ?? 42,
    diffOutput: options.diff,
    root: options.root,
    config: options.config,
    compositionA: options.compositionA,
    compositionB: options.compositionB,
    concurrency: options.concurrency,
    context,
  });
  if (!runReport.isMachine()) {
    const useColor = colorEnabled() && Boolean(process.stderr?.isTTY);
    const pill = statusPill(result.maxDifference === 0 ? "PASS" : "WARN", { color: useColor });
    runReport.diagnostic(`${pill} ${sectionHeader("Comparison Summary:")}`);
    runReport.diagnostic(
      renderTable(
        [
          ["Frames compared", String(result.frames.length)],
          ["Average diff (0-255)", result.averageDifference.toFixed(4)],
          ["Max diff", result.maxDifference.toFixed(4)],
          ["Worst frames", result.worstFrames.join(", ") || "none"],
        ],
        { headers: ["METRIC", "VALUE"], separator: true, indent: 2 },
      ),
    );
  }
  runReport.result({
    frames: result.frames,
    averageDifference: result.averageDifference,
    maxDifference: result.maxDifference,
    worstFrames: result.worstFrames,
    identical: result.maxDifference === 0,
  });
  if (options.diff) runReport.artifact({ kind: "diff", path: options.diff, units: 1, unit: "image" });
  if (options.failOnDifference === true && result.maxDifference > 0) {
    throw createError(ErrorCode.CC9002, {
      reason: `Compositions differ (max pixel difference ${result.maxDifference.toFixed(2)}).`,
    });
  }
}

