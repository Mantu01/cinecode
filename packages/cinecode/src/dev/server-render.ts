import type { AudioBuffer } from "../audio/types.js";
import type { Composition } from "../core/types/index.js";
import {
  assembleTimelineComposition,
  composeSceneComposition,
  resolveAudioBuffer,
  resolveImageClip,
  type ManifestProject,
} from "../manifest/index.js";
import { renderImageBuffer } from "../renderer/image.js";
import { encodeWavBuffer } from "../audio/muxer.js";
import { createError, ErrorCode } from "../errors/index.js";
import type { DevNode, PreviewFrame } from "./types.js";
import {
  PreviewEngine,
  type EffectsPreviewMode,
  type PreviewCameraState,
  type PreviewLayerState,
} from "../renderer/preview-engine.js";
import type { ResolutionScale } from "../renderer/scale.js";

export interface ServerPreviewOptions {
  readonly scale?: ResolutionScale;
  readonly camera?: PreviewCameraState;
  readonly effectsMode?: EffectsPreviewMode;
  readonly layerState?: PreviewLayerState;
  readonly format?: "png" | "jpeg";
  readonly overrideComposition?: Composition;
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

function encodeCanvasFrame(
  canvas: unknown,
  format: "png" | "jpeg",
): { readonly buffer: Buffer; readonly contentType: string } {
  const target = canvas as { toBuffer(mime: string, quality?: number): Buffer };
  if (format === "jpeg") {
    try {
      return { buffer: target.toBuffer("image/jpeg", 0.8), contentType: "image/jpeg" };
    // Note: handled: fall back to PNG if JPEG encoding is unavailable
    } catch {
      return { buffer: target.toBuffer("image/png"), contentType: "image/png" };
    }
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
}

/** Downsamples an AudioBuffer into normalized waveform peaks for Studio DAW UIs. */
export function computeAudioWaveform(buffer: AudioBuffer, requestedBuckets = 128): AudioWaveformSummary {
  const buckets = Math.max(16, Math.min(2048, Math.floor(requestedBuckets)));
  const duration = buffer.sampleRate > 0 ? buffer.length / buffer.sampleRate : 0;
  const peaks: number[] = [];
  const minMax: [number, number][] = [];
  const framesPerBucket = Math.max(1, Math.floor(buffer.length / buckets));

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
        if (sample < min) min = sample;
        if (sample > max) max = sample;
        const abs = Math.abs(sample);
        if (abs > peak) peak = abs;
      }
    }
    peaks.push(Number(peak.toFixed(4)));
    minMax.push([Number(min.toFixed(4)), Number(max.toFixed(4))]);
  }
  return { sampleRate: buffer.sampleRate, channels: buffer.channels, duration, buckets, peaks, minMax };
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
  const overrideComposition = opts.overrideComposition ?? overrideArg;
  const safeFrame = Number.isFinite(frame) && frame >= 0 ? Math.floor(frame) : 0;
  const effectiveKind = resolveManifestKind(project, node);

  switch (effectiveKind) {
    case "image": {
      const resolvedImage = await resolveImageClip(project, node.id);
      const width = Math.max(1, Math.round(resolvedImage.width * scale));
      const height = Math.max(1, Math.round(resolvedImage.height * scale));
      const buffer = await renderImageBuffer(resolvedImage.clips, {
        width,
        height,
        background: resolvedImage.background,
        format: format === "jpeg" ? "jpg" : "png",
        scaleFactor: scale,
      });
      return {
        buffer,
        contentType: format === "jpeg" ? "image/jpeg" : "image/png",
        width,
        height,
        frame: 0,
        pass: scale >= 1 && effectsMode === "full" ? "final" : "draft",
        effectsMode,
      };
    }
    case "audio": {
      const buffer = await resolveAudioBuffer(project, node.id);
      return { buffer: encodeWavBuffer(buffer), contentType: "audio/wav", frame: 0 };
    }
    case "scene":
    case "timeline": {
      const composition = effectiveKind === "timeline"
        ? (overrideComposition ?? await assembleTimelineComposition(project, node.id))
        : await composeSceneComposition(project, node.id);
      const engine = new PreviewEngine(composition, {
        scale,
        effectsMode,
        camera,
        layerState: opts.layerState,
      });
      const renderResult = await engine.render(safeFrame);
      const encoded = encodeCanvasFrame(renderResult.canvas, format);
      const width = renderResult.canvas.width;
      const height = renderResult.canvas.height;
      engine.dispose();
      return {
        buffer: encoded.buffer,
        contentType: encoded.contentType,
        width,
        height,
        frame: safeFrame,
        pass: scale >= 1 && effectsMode !== "fast" ? "final" : "draft",
        effectsMode,
        renderTimeMs: renderResult.renderTimeMs,
      };
    }
    default:
      throw createError(ErrorCode.CC4001, { reason: `Node kind '${node.kind}' is not previewable.` });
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
