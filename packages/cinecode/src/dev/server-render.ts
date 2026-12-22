import type { AudioBuffer } from "../audio/types.js";
import { measureTruePeakDb } from "../audio/limiter.js";
import { measureLufs } from "../audio/loudness.js";
import { compositionTotalFrames } from "../core/time/index.js";
import type { Composition } from "../core/types/index.js";
import type { PreviewOnionSkinConfig } from "./hmr/worker-types.js";
import {
  assembleTimelineComposition,
  composeSceneComposition,
  resolveAudioBuffer,
  resolveImageClip,
  type ManifestProject,
} from "../manifest/index.js";
import { renderImageBuffer } from "../renderer/image.js";
import { encodeWav } from "../audio/muxer.js";
import { createError, ErrorCode } from "../errors/index.js";
import type { DevNode, PreviewFrame } from "./types.js";
import {
  PreviewEngine,
  type EffectsPreviewMode,
  type PreviewCameraState,
  type PreviewLayerState,
} from "../renderer/preview-engine.js";
import type { ResolutionScale } from "../renderer/engine-types.js";

export type PreviewImageFormat = "png" | "jpeg" | "webp" | "avif";

export interface ServerPreviewOptions {
  readonly scale?: ResolutionScale;
  readonly camera?: PreviewCameraState;
  readonly effectsMode?: EffectsPreviewMode;
  readonly layerState?: PreviewLayerState;
  readonly format?: PreviewImageFormat;
  readonly quality?: number;
  readonly overrideComposition?: Composition;
  readonly mediaCache?: import("../media/cache.js").MediaCache | null;
  readonly engine?: PreviewEngine;
  readonly abortSignal?: AbortSignal;
  readonly seed?: number;
  readonly requestSeq?: number;
  readonly onionSkin?: PreviewOnionSkinConfig;
  readonly componentRegistry?: import("../core/define/component-registry.js").ComponentRegistry;
  readonly rootDir?: string;
  readonly mediaDir?: string;
}

async function applyOnionSkinOverlay(
  engine: PreviewEngine,
  composition: Composition,
  mainCanvas: import("@napi-rs/canvas").Canvas,
  safeFrame: number,
  config: PreviewOnionSkinConfig,
): Promise<import("@napi-rs/canvas").Canvas> {
  const prevCount = Math.max(0, Math.min(3, Math.round(config.prevFrames ?? 1)));
  const nextCount = Math.max(0, Math.min(3, Math.round(config.nextFrames ?? 1)));
  if (prevCount === 0 && nextCount === 0) return mainCanvas;
  const { createCanvas } = await import("@napi-rs/canvas");
  const w = mainCanvas.width;
  const h = mainCanvas.height;
  const out = createCanvas(w, h);
  const outCtx = out.getContext("2d");
  outCtx.drawImage(mainCanvas, 0, 0);

  const mainCtx = mainCanvas.getContext("2d");
  const baseData = mainCtx.getImageData(0, 0, w, h).data;
  const hasOpaqueBg = (baseData[3] ?? 0) > 240;
  const bgR = baseData[0] ?? 0;
  const bgG = baseData[1] ?? 0;
  const bgB = baseData[2] ?? 0;
  const baseOpacity = Math.max(0.08, Math.min(0.65, config.opacity ?? 0.35));
  const totalFrames = Math.max(1, compositionTotalFrames(composition));
  const ghostScratch = createCanvas(w, h);
  const ghostCtx = ghostScratch.getContext("2d");

  const drawGhost = async (targetFrame: number, alpha: number, tint: readonly [number, number, number]): Promise<void> => {
    const res = await engine.render(targetFrame);
    const srcCtx = res.canvas.getContext("2d");
    const img = srcCtx.getImageData(0, 0, w, h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3] ?? 0;
      if (a === 0) continue;
      if (hasOpaqueBg) {
        const diff = Math.abs((d[i] ?? 0) - bgR) + Math.abs((d[i + 1] ?? 0) - bgG) + Math.abs((d[i + 2] ?? 0) - bgB);
        if (diff <= 14) {
          d[i + 3] = 0;
          continue;
        }
      }
      d[i] = tint[0];
      d[i + 1] = tint[1];
      d[i + 2] = tint[2];
    }
    ghostCtx.putImageData(img, 0, 0);
    outCtx.save();
    outCtx.globalAlpha = alpha;
    outCtx.drawImage(ghostScratch, 0, 0);
    outCtx.restore();
  };

  for (let i = 1; i <= prevCount; i += 1) {
    if (safeFrame - i >= 0) await drawGhost(safeFrame - i, baseOpacity / i, [244, 96, 108]);
  }
  for (let i = 1; i <= nextCount; i += 1) {
    if (safeFrame + i < totalFrames) await drawGhost(safeFrame + i, baseOpacity / i, [56, 189, 248]);
  }
  return out;
}

function resolveManifestKind(
  project: ManifestProject,
  node: DevNode,
): "image" | "audio" | "scene" | "timeline" | DevNode["kind"] {
  if (node.manifestKind) return node.manifestKind;
  if (node.kind === "image" || node.kind === "audio" || node.kind === "scene" || node.kind === "timeline") {
    return node.kind;
  }
  const key = node.id.toLowerCase();
  if (project.manifest?.timelines?.some((e) => e.id.toLowerCase() === key)) return "timeline";
  if (project.manifest?.scenes?.some((e) => e.id.toLowerCase() === key)) return "scene";
  if (project.manifest?.images?.some((e) => e.id.toLowerCase() === key)) return "image";
  if (project.manifest?.audio?.some((e) => e.id.toLowerCase() === key)) return "audio";
  return node.kind;
}

export function encodeCanvasFrame(
  canvas: unknown,
  format: PreviewImageFormat,
  quality = 85,
): { readonly buffer: Buffer; readonly contentType: string } {
  const target = canvas as { toBuffer(mime: string, quality?: number): Buffer };
  const clampedQ = Math.max(0.01, Math.min(1, (quality > 1 ? quality / 100 : quality)));
  if (format === "jpeg") {
    try {
      return { buffer: target.toBuffer("image/jpeg", clampedQ), contentType: "image/jpeg" };
    // Note: handled: fall back to PNG if JPEG encoding is unavailable
    } catch {
      return { buffer: target.toBuffer("image/png"), contentType: "image/png" };
    }
  }
  if (format === "webp") {
    return { buffer: target.toBuffer("image/webp", clampedQ), contentType: "image/webp" };
  }
  if (format === "avif") {
    return { buffer: target.toBuffer("image/avif", clampedQ), contentType: "image/avif" };
  }
  return { buffer: target.toBuffer("image/png"), contentType: "image/png" };
}

export interface AudioWaveformSummary {
  readonly sampleRate: number;
  readonly channels: number;
  readonly duration: number;
  readonly buckets: number;
  readonly peaks: readonly number[];
  readonly minMax: readonly (readonly [number, number])[];
  readonly integratedLufs: number;
  readonly shortTermLufs: number;
  readonly truePeakDb: number;
}

function finiteDb(value: number, fallbackDb: number): number {
  if (Number.isFinite(value)) return Number(Math.max(-96, value).toFixed(2));
  return Number(Math.max(-96, fallbackDb).toFixed(2));
}

/** Downsamples an AudioBuffer into waveform peaks plus upfront LUFS and dBTP meters. */
export function computeAudioWaveform(buffer: AudioBuffer, requestedBuckets = 128): AudioWaveformSummary {
  const buckets = Math.max(16, Math.min(2048, Math.floor(requestedBuckets)));
  const duration = buffer.sampleRate > 0 ? buffer.length / buffer.sampleRate : 0;
  const peaks: number[] = [];
  const minMax: [number, number][] = [];
  const framesPerBucket = Math.max(1, Math.floor(buffer.length / buckets));

  let sumSq = 0;
  let totalSamples = 0;
  for (let b = 0; b < buckets; b += 1) {
    const startFrame = b * framesPerBucket;
    const endFrame = b === buckets - 1 ? buffer.length : Math.min(buffer.length, startFrame + framesPerBucket);
    let min = 0;
    let max = 0;
    let peak = 0;
    for (let f = startFrame; f < endFrame; f += 1) {
      const idx = f * buffer.channels;
      for (let c = 0; c < buffer.channels; c += 1) {
        const sample = buffer.data[idx + c] ?? 0;
        sumSq += sample * sample;
        totalSamples += 1;
        if (sample < min) min = sample;
        if (sample > max) max = sample;
        const abs = Math.abs(sample);
        if (abs > peak) peak = abs;
      }
    }
    peaks.push(Number(peak.toFixed(4)));
    minMax.push([Number(min.toFixed(4)), Number(max.toFixed(4))]);
  }

  const rms = totalSamples > 0 ? Math.sqrt(sumSq / totalSamples) : 0;
  const rmsDb = rms > 1e-6 ? -0.691 + 20 * Math.log10(rms) : -96;
  const loudness = measureLufs(buffer);
  const lastShort = loudness.shortTermLufs.at(-1)?.lufs ?? loudness.momentaryLufs.at(-1)?.lufs ?? loudness.integratedLufs;
  const integratedLufs = finiteDb(loudness.integratedLufs, rmsDb);
  const shortTermLufs = finiteDb(lastShort, integratedLufs);
  const truePeakDb = finiteDb(measureTruePeakDb(buffer), -96);

  return { sampleRate: buffer.sampleRate, channels: buffer.channels, duration, buckets, peaks, minMax, integratedLufs, shortTermLufs, truePeakDb };
}

export async function produceServerPreview(
  project: ManifestProject,
  node: DevNode,
  frame: number,
  scaleOrOptions: ResolutionScale | ServerPreviewOptions = 0.5,
  cameraArg?: PreviewCameraState,
  overrideArg?: Composition,
): Promise<PreviewFrame> {
  const opts: ServerPreviewOptions = typeof scaleOrOptions === "number"
    ? { scale: scaleOrOptions, camera: cameraArg, overrideComposition: overrideArg }
    : scaleOrOptions;
  const scale = opts.scale ?? 0.5;
  const camera = opts.camera ?? cameraArg;
  const effectsMode = opts.effectsMode ?? "full";
  const format = opts.format ?? "png";
  const quality = opts.quality ?? 85;
  const overrideComposition = opts.overrideComposition ?? overrideArg;
  const safeFrame = Number.isFinite(frame) && frame >= 0 ? Math.floor(frame) : 0;
  const effectiveKind = resolveManifestKind(project, node);

  if (opts.abortSignal?.aborted) {
    throw createError(ErrorCode.CC4003, { reason: "Preview frame request superseded" });
  }

  switch (effectiveKind) {
    case "image": {
      const resolvedImage = await resolveImageClip(project, node.id);
      const width = Math.max(1, Math.round(resolvedImage.width * scale));
      const height = Math.max(1, Math.round(resolvedImage.height * scale));
      const imgFormat = format === "jpeg" ? "jpg" : format === "webp" ? "webp" : "png";
      const rawBuffer = await renderImageBuffer(resolvedImage.clips, {
        width,
        height,
        background: resolvedImage.background,
        format: imgFormat,
        quality: quality > 1 ? Math.round(quality) : Math.round(quality * 100),
        scaleFactor: scale,
      });
      if (format === "avif") {
        const { loadImage, Canvas } = await import("@napi-rs/canvas");
        const img = await loadImage(rawBuffer);
        const c = new Canvas(img.width, img.height);
        c.getContext("2d").drawImage(img, 0, 0);
        const encoded = encodeCanvasFrame(c, "avif", quality);
        return {
          buffer: encoded.buffer,
          contentType: encoded.contentType,
          width,
          height,
          frame: 0,
          pass: scale >= 1 && effectsMode === "full" ? "final" : "draft",
          effectsMode,
        };
      }
      return {
        buffer: rawBuffer,
        contentType: format === "jpeg" ? "image/jpeg" : format === "webp" ? "image/webp" : "image/png",
        width,
        height,
        frame: 0,
        pass: scale >= 1 && effectsMode === "full" ? "final" : "draft",
        effectsMode,
      };
    }
    case "audio": {
      const buffer = await resolveAudioBuffer(project, node.id);
      return { buffer: encodeWav(buffer), contentType: "audio/wav", frame: 0 };
    }
    case "scene":
    case "timeline": {
      const composition = effectiveKind === "timeline"
        ? (overrideComposition ?? await assembleTimelineComposition(project, node.id))
        : await composeSceneComposition(project, node.id);
      let engine = opts.engine;
      let ownsEngine = false;
      if (engine) {
        engine.setScale(scale);
        engine.setEffectsMode(effectsMode);
        engine.setCamera(camera);
        engine.setLayerState(opts.layerState);
      } else {
        engine = new PreviewEngine(composition, {
          scale,
          effectsMode,
          camera,
          layerState: opts.layerState,
          mediaCache: opts.mediaCache ?? null,
          seed: opts.seed,
          ...(opts.componentRegistry ? { componentRegistry: opts.componentRegistry } : {}),
          ...(opts.rootDir ? { rootDir: opts.rootDir } : {}),
          ...(opts.mediaDir ? { mediaDir: opts.mediaDir } : {}),
        });
        ownsEngine = true;
      }
      try {
        const renderResult = await engine.render(safeFrame);
        if (opts.abortSignal?.aborted) {
          throw createError(ErrorCode.CC4003, { reason: "Preview frame request superseded" });
        }
        const finalCanvas = opts.onionSkin?.enabled
          ? await applyOnionSkinOverlay(engine, composition, renderResult.canvas, safeFrame, opts.onionSkin)
          : renderResult.canvas;
        const encoded = encodeCanvasFrame(finalCanvas, format, quality);
        const width = finalCanvas.width;
        const height = finalCanvas.height;
        return {
          buffer: encoded.buffer,
          contentType: encoded.contentType,
          width,
          height,
          frame: safeFrame,
          pass: scale >= 1 && effectsMode !== "fast" ? "final" : "draft",
          effectsMode,
          renderTimeMs: renderResult.renderTimeMs,
          ...(renderResult.profile ? { profile: renderResult.profile } : {}),
        };
      } finally {
        if (ownsEngine) engine.dispose();
      }
    }
    default:
      throw createError(ErrorCode.CC4001, {
        frame: safeFrame,
        source: node.id,
        reason: `Node kind '${node.kind}' is not previewable.`,
      });
  }
}

export async function resolveServerComposition(
  project: ManifestProject,
  node: DevNode,
  overrideComposition?: Composition,
): Promise<Composition | null> {
  const effectiveKind = resolveManifestKind(project, node);
  if (effectiveKind === "image" || effectiveKind === "audio") return null;
  if (overrideComposition && (effectiveKind === "timeline" || overrideComposition.name === node.id)) {
    return overrideComposition;
  }
  if (effectiveKind === "scene") return composeSceneComposition(project, node.id);
  if (effectiveKind === "timeline") return assembleTimelineComposition(project, node.id);
  return null;
}

/** Renders a preview frame using pooled long-lived PreviewEngine instances keyed by node and revision. */
export async function producePooledServerPreview(params: {
  readonly project: ManifestProject;
  readonly node: DevNode;
  readonly frame: number;
  readonly scale: ResolutionScale;
  readonly revision: number;
  readonly pooledEngines: Map<string, { readonly revision: number; readonly seed?: number; readonly engine: PreviewEngine }>;
  readonly options: ServerPreviewOptions;
  readonly overrideComposition?: Composition;
}): Promise<PreviewFrame> {
  for (const [key, entry] of params.pooledEngines.entries()) {
    if (entry.revision !== params.revision) {
      entry.engine.dispose();
      params.pooledEngines.delete(key);
    }
  }
  const desiredSeed = params.options.seed ?? 0;
  let pooled = params.pooledEngines.get(params.node.id);
  const comp = params.options.overrideComposition ?? await resolveServerComposition(
    params.project,
    params.node,
    params.overrideComposition,
  );
  if (comp && (!pooled || pooled.seed !== desiredSeed)) {
    pooled?.engine.dispose();
    const engine = new PreviewEngine(comp, {
      scale: params.options.scale ?? params.scale,
      effectsMode: params.options.effectsMode ?? "full",
      camera: params.options.camera,
      layerState: params.options.layerState,
      mediaCache: params.options.mediaCache ?? null,
      seed: desiredSeed,
      ...(params.options.componentRegistry ? { componentRegistry: params.options.componentRegistry } : {}),
      ...(params.options.rootDir ? { rootDir: params.options.rootDir } : {}),
      ...(params.options.mediaDir ? { mediaDir: params.options.mediaDir } : {}),
    });
    pooled = { revision: params.revision, seed: desiredSeed, engine };
    params.pooledEngines.set(params.node.id, pooled);
  }
  return produceServerPreview(params.project, params.node, params.frame, {
    ...params.options,
    ...(pooled ? { engine: pooled.engine } : {}),
  });
}
