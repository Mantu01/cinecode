import { dirname, extname, join } from "node:path";
import { encodeWavBuffer } from "../../audio/muxer.js";
import { compositionConversion, compositionTotalFrames } from "../../core/time/index.js";
import { buildInteractiveStoryBundle } from "../../encoder/story-bundler.js";
import { createMediaCache } from "../../media/cache.js";
import { renderCompositionsToPdf } from "../../pdf/index.js";
import { processPipelineAudio } from "../../pipeline/pipeline-audio.js";
import { exportAudioBufferToFile, type AudioOnlyFormat } from "../../pipeline/pipeline-audio-only.js";
import { createProgressReporter } from "../../pipeline/progress.js";
import { getPluginRegistry } from "../../plugin/registry.js";
import { createRenderSession } from "../../renderer/session.js";
import { renderHybridPdfFrames, renderSingleFrameSvg } from "../shared/vector-export.js";
import { runReport } from "../output/run-report.js";
import type { ExportTargetContext, ExportTargetFormat, ExportTargetHandler, ExportTargetResult } from "./export.js";

function parsePageIndices(spec: string | undefined, totalFrames: number, maxPages?: number): number[] {
  const maxFrame = Math.max(0, totalFrames - 1);
  if (!spec || !spec.trim()) return [0];
  const limit = maxPages !== undefined && maxPages >= 1 ? Math.floor(maxPages) : 120;
  const cleaned = spec.trim().toLowerCase();
  if (cleaned === "all") {
    return Array.from({ length: Math.min(totalFrames, limit) }, (_, i) => i);
  }
  const indices: number[] = [];
  for (const part of cleaned.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const dash = trimmed.indexOf("-");
    if (dash > 0) {
      const start = Math.max(0, Math.min(maxFrame, parseInt(trimmed.slice(0, dash), 10) || 0));
      const end = Math.max(start, Math.min(maxFrame, parseInt(trimmed.slice(dash + 1), 10) || start));
      for (let i = start; i <= end; i += 1) indices.push(i);
    } else {
      const n = parseInt(trimmed, 10);
      if (Number.isFinite(n)) indices.push(Math.max(0, Math.min(maxFrame, n)));
    }
  }
  const unique = indices.length > 0 ? Array.from(new Set(indices)) : [0];
  return maxPages !== undefined && maxPages >= 1 ? unique.slice(0, Math.floor(maxPages)) : unique;
}

async function exportAudioTarget(ctx: ExportTargetContext, format: AudioOnlyFormat): Promise<ExportTargetResult> {
  const totalFrames = Math.max(1, compositionTotalFrames(ctx.composition));
  const cacheDir = ctx.resolution.context.roots.cache;
  const mediaCache = createMediaCache(join(cacheDir, "media"));
  await mediaCache.initialize();
  const registry = ctx.resolution.pluginRegistry ?? getPluginRegistry();
  const reporter = createProgressReporter({
    totalFrames,
    silent: runReport.isMachine() || runReport.isQuiet(),
    terminal: false,
    onProgress: (ev) => {
      runReport.progress({
        phase: ev.stage,
        current: ev.completed ?? ev.frame ?? 0,
        total: ev.total ?? ev.totalFrames ?? totalFrames,
        percent: ev.percent,
        unit: "frames",
        message: `Exporting ${format}`,
      });
    },
  });

  const { mixResult, duration, audioStats } = await processPipelineAudio({
    composition: ctx.composition,
    processedComposition: ctx.composition,
    totalFrames,
    renderConversion: compositionConversion(ctx.composition),
    mediaCache,
    cacheDir,
    outputPath: ctx.outputPath,
    allowSilentAudio: true,
    forceAudio: false,
    muxPlan: null,
    registry,
    reporter,
  });

  if (audioStats) {
    ctx.reportStats?.({
      durationMs: Math.round(duration * 1000),
      ...(audioStats.integratedLufs !== undefined ? { integratedLufs: audioStats.integratedLufs } : {}),
    });
  } else {
    ctx.reportStats?.({ durationMs: Math.round(duration * 1000) });
  }

  if (format === "wav") {
    return encodeWavBuffer(mixResult.buffer, 16);
  }

  const encoded = await exportAudioBufferToFile(mixResult.buffer, ctx.outputPath, {
    format,
    overwrite: true,
    bitrateKbps: ctx.options.optimize ? 192 : 256,
  });
  return { alreadyWritten: true, bytes: encoded.fileSize };
}

/** Registers the vector SVG, hybrid PDF, standalone audio, and HTML5 story export targets. */
export function registerMediaExportTargets(
  register: (target: ExportTargetFormat, handler: ExportTargetHandler) => void,
): void {
  register("svg", async (ctx) => {
    const totalFrames = Math.max(1, compositionTotalFrames(ctx.composition));
    const frames = parsePageIndices(ctx.options.pages, totalFrames, ctx.options.maxPages);
    const firstFrame = frames[0] ?? 0;
    const session = createRenderSession({ id: "svg-cli-export" });
    try {
      const firstResult = await renderSingleFrameSvg(ctx.composition, firstFrame, {
        optimize: ctx.options.optimize === true,
        rootDir: ctx.resolution.root,
        mediaDir: ctx.resolution.context.roots.media,
        sourceDir: ctx.resolution.context.roots.source,
        session,
      });
      let totalBytes = firstResult.bytes;
      let totalHybridClips = firstResult.hybridClips.length;
      if (frames.length > 1 && ctx.writeExtraArtifact) {
        const ext = extname(ctx.outputPath) || ".svg";
        const stem = ext ? ctx.outputPath.slice(0, ctx.outputPath.length - ext.length) : ctx.outputPath;
        const outDir = dirname(ctx.outputPath);
        const baseStem = stem.slice(outDir.length + 1);
        for (let i = 1; i < frames.length; i += 1) {
          const frameIndex = frames[i]!;
          const extraRes = await renderSingleFrameSvg(ctx.composition, frameIndex, {
            optimize: ctx.options.optimize === true,
            rootDir: ctx.resolution.root,
            mediaDir: ctx.resolution.context.roots.media,
            sourceDir: ctx.resolution.context.roots.source,
            session,
          });
          totalBytes += extraRes.bytes;
          totalHybridClips += extraRes.hybridClips.length;
          const pagePath = join(outDir, `${baseStem}-page-${i + 1}${ext}`);
          await ctx.writeExtraArtifact(pagePath, extraRes.svg, "frame");
        }
      }
      ctx.reportStats?.({ frame: firstFrame, pages: frames.length, bytes: totalBytes, hybridClips: totalHybridClips });
      return firstResult.svg;
    } finally {
      session.dispose();
    }
  });

  register("pdf", async (ctx) => {
    const totalFrames = Math.max(1, compositionTotalFrames(ctx.composition));
    if (ctx.options.pages?.trim().toLowerCase() === "all") {
      const selected = await ctx.resolution.selected();
      if (selected.length > 1) {
        const capped =
          ctx.options.maxPages !== undefined && ctx.options.maxPages >= 1
            ? selected.slice(0, Math.floor(ctx.options.maxPages))
            : selected;
        const res = await renderCompositionsToPdf(capped, {
          dpi: ctx.options.dpi,
          title: ctx.composition.name,
        });
        ctx.reportStats?.({ pages: res.pages, vectorLayers: res.vectorLayers, rasterLayers: res.rasterLayers });
        return res.buffer;
      }
    }
    const frames = parsePageIndices(ctx.options.pages, totalFrames, ctx.options.maxPages);
    const res = await renderHybridPdfFrames(ctx.composition, {
      frames,
      dpi: ctx.options.dpi,
      title: ctx.composition.name,
    });
    ctx.reportStats?.({ pages: res.pages, vectorLayers: res.vectorLayers, rasterLayers: res.rasterLayers });
    return res.buffer;
  });

  register("wav", (ctx) => exportAudioTarget(ctx, "wav"));
  register("mp3", (ctx) => exportAudioTarget(ctx, "mp3"));
  register("flac", (ctx) => exportAudioTarget(ctx, "flac"));

  register("html", async (ctx) => {
    const bundle = await buildInteractiveStoryBundle(ctx.composition, {
      title: ctx.composition.name,
      embedAssets: ctx.options.embedAssets !== false,
      optimize: ctx.options.optimize === true,
      rootDir: ctx.resolution.root,
      mediaDir: ctx.resolution.context.roots.media,
      cacheDir: ctx.resolution.context.roots.cache,
    });
    ctx.reportStats?.({
      frames: bundle.frameCount,
      bytes: bundle.bytes,
      hasAudio: bundle.hasAudio ? 1 : 0,
      has3d: bundle.has3d ? 1 : 0,
    });
    return bundle.html;
  });
}
