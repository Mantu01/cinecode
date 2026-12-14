import type { Clip, Composition } from "../core/types/index.js";
import { allClips } from "../core/types/tracks.js";
import { compositionConversion, compositionTotalFrames } from "../core/time/index.js";
import { parseDurationInput } from "../core/time-input.js";
import { createRenderSession, renderFrame } from "../renderer/engine.js";
import { createMediaCache } from "../media/cache.js";
import { prepareAudioTracks } from "../audio/prepare.js";
import { resolveAudioTrackContext } from "../audio/bus-mixer.js";
import { mixAudioTracks } from "../audio/mixer.js";
import { encodeWavBuffer } from "../audio/muxer.js";
import { extractCompositionScene3d } from "../model-3d/export-scene-extract.js";
import { exportSceneToGlb } from "../model-3d/exporters/glb.js";
import {
  renderStoryDocument,
  type StoryClipSummary,
  type StoryFramePoster,
  type StoryTrackSummary,
} from "./story-template.js";

export interface StoryBundleOptions {
  readonly title?: string;
  readonly author?: string;
  readonly watermark?: boolean;
  readonly embedAssets?: boolean;
  readonly optimize?: boolean;
  readonly maxPreviewFrames?: number;
  readonly rootDir?: string;
  readonly mediaDir?: string;
  readonly cacheDir?: string;
  readonly includeAudio?: boolean;
  readonly include3d?: boolean;
  readonly seed?: number;
}

export interface StoryBundleBuildResult {
  readonly html: string;
  readonly bytes: number;
  readonly frameCount: number;
  readonly hasAudio: boolean;
  readonly has3d: boolean;
}

function toSeconds(value: number | string | undefined, fps: number, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = parseDurationInput(value, fps);
    if (parsed.ok) return parsed.seconds;
  }
  return fallback;
}

function resolveBackground(composition: Composition): string {
  const bg = composition.background;
  if (typeof bg === "string") return bg;
  if (bg && typeof bg === "object" && "color" in bg && typeof (bg as { color?: unknown }).color === "string") {
    return (bg as { color: string }).color;
  }
  return "#0f172a";
}

function summarizeClip(clip: Clip, fps: number, compDuration: number): StoryClipSummary {
  const startSec = toSeconds("start" in clip ? clip.start : 0, fps, 0);
  const rawDur = "duration" in clip ? toSeconds(clip.duration, fps, compDuration - startSec) : compDuration - startSec;
  const endSec = "end" in clip && clip.end !== undefined ? toSeconds(clip.end, fps, startSec + rawDur) : startSec + rawDur;
  const color = "fill" in clip && typeof clip.fill === "string"
    ? clip.fill
    : "color" in clip && typeof clip.color === "string"
      ? clip.color
      : undefined;
  const label = clip.type === "text"
    ? ("content" in clip && typeof clip.content === "string"
        ? clip.content
        : "text" in clip && typeof clip.text === "string"
          ? clip.text
          : undefined)
    : undefined;
  const xform = "transform" in clip ? clip.transform : undefined;
  return {
    type: clip.type,
    name: "name" in clip && typeof clip.name === "string" ? clip.name : undefined,
    startSec: Math.round(startSec * fps) / fps,
    endSec: Math.round(endSec * fps) / fps,
    opacity: "opacity" in clip && typeof clip.opacity === "number" ? clip.opacity : undefined,
    color,
    label,
    x: typeof xform?.x === "number" ? xform.x : undefined,
    y: typeof xform?.y === "number" ? xform.y : undefined,
    width: "width" in clip && typeof clip.width === "number" ? clip.width : undefined,
    height: "height" in clip && typeof clip.height === "number" ? clip.height : undefined,
  };
}

function summarizeTracks(composition: Composition): StoryTrackSummary[] {
  const fps = composition.fps || 30;
  const duration = compositionTotalFrames(composition) / Math.max(1, fps);
  return composition.rootTimeline.tracks.map((track, idx) => ({
    name: track.name ?? `${track.kind ?? "visual"}-${idx + 1}`,
    kind: track.kind ?? "visual",
    clips: track.clips.map((clip) => summarizeClip(clip, fps, duration)),
  }));
}

function selectSampleFrameIndices(totalFrames: number, maxSamples: number): number[] {
  if (totalFrames <= 0) return [0];
  if (totalFrames <= maxSamples) {
    return Array.from({ length: totalFrames }, (_, i) => i);
  }
  const indices: number[] = [];
  for (let i = 0; i < maxSamples; i += 1) {
    indices.push(Math.min(totalFrames - 1, Math.round((i * (totalFrames - 1)) / (maxSamples - 1))));
  }
  return Array.from(new Set(indices));
}

function has3dClips(composition: Composition): boolean {
  return allClips(composition.rootTimeline).some(
    (clip) => clip.type === "model3d" || clip.type === "text3d" || clip.type === "multiCamera",
  );
}

/** Synchronous self-contained HTML5 story builder using interactive layer rendering. */
export function bundleStoryHtml(composition: Composition, options: StoryBundleOptions = {}): string {
  const totalFrames = Math.max(1, compositionTotalFrames(composition));
  const title = options.title || composition.name || "Cinecode Interactive Story";
  return renderStoryDocument({
    title,
    width: composition.width,
    height: composition.height,
    fps: composition.fps || 30,
    totalFrames,
    background: resolveBackground(composition),
    author: options.author,
    watermarkText: options.watermark ? "Cinecode Review" : undefined,
    tracks: summarizeTracks(composition),
    frames: [],
  });
}

/** Async interactive HTML5 story builder embedding rendered PNG keyframes, mixed WAV audio, and GLB 3D scene data. */
export async function buildInteractiveStoryBundle(
  composition: Composition,
  options: StoryBundleOptions = {},
): Promise<StoryBundleBuildResult> {
  const fps = composition.fps || 30;
  const totalFrames = Math.max(1, compositionTotalFrames(composition));
  const embedAssets = options.embedAssets !== false;
  const maxFrames = options.optimize ? Math.min(options.maxPreviewFrames ?? 12, 12) : Math.min(options.maxPreviewFrames ?? 24, 24);
  const maxPosterWidth = options.optimize ? 640 : 960;
  const posterScale = composition.width > maxPosterWidth ? maxPosterWidth / composition.width : 1;
  const MAX_EMBED_BYTES = 8 * 1024 * 1024;
  let embeddedFrameBytes = 0;
  const frames: StoryFramePoster[] = [];

  if (embedAssets) {
    const sampleIndices = selectSampleFrameIndices(totalFrames, Math.max(1, maxFrames));
    const session = createRenderSession();
    try {
      for (const frameIdx of sampleIndices) {
        const rendered = await renderFrame(composition, frameIdx, options.seed ?? 0, {
          session,
          resolutionScale: posterScale,
        });
        const png = (rendered.canvas as { toBuffer(mime: "image/png"): Buffer }).toBuffer("image/png");
        if (frames.length > 0 && embeddedFrameBytes + png.length > MAX_EMBED_BYTES) break;
        embeddedFrameBytes += png.length;
        frames.push({ index: frameIdx, pngDataUrl: `data:image/png;base64,${png.toString("base64")}` });
      }
    } finally {
      session.dispose();
    }
  }

  let audioWavDataUrl: string | undefined;
  const audioTracks = composition.rootTimeline.tracks.filter((track) => track.kind === "audio");
  if (embedAssets && options.includeAudio !== false && audioTracks.length > 0 && options.cacheDir) {
    try {
      const sampleRate = composition.audio?.sampleRate ?? 22050;
      const channels = composition.audio?.channels ?? 1;
      const duration = Math.min(30, totalFrames / Math.max(1, fps));
      const mediaCache = createMediaCache(`${options.cacheDir}/media`);
      await mediaCache.initialize();
      const conversion = compositionConversion(composition);
      const tracks = [];
      for (const track of audioTracks) {
        const resolved = resolveAudioTrackContext(composition, track);
        const prepared = await prepareAudioTracks(track.clips, {
          cache: mediaCache,
          sampleRate,
          channels,
          duration,
          stemCacheDir: options.cacheDir,
          conversion,
          trackNames: [track.name ?? "audio"],
          trackMuted: resolved.muted,
          trackSolo: resolved.solo,
          trackVolume: track.volume,
          trackBusId: resolved.busId,
        });
        tracks.push(...prepared);
      }
      if (tracks.length > 0) {
        const mixed = mixAudioTracks(tracks, {
          sampleRate,
          channels,
          masterVolume: composition.audio?.masterVolume ?? 1,
          duration,
          sidechains: composition.audio?.sidechains,
          buses: composition.audio?.buses,
        });
        if (!mixed.report.silent && mixed.buffer.length > 0) {
          const wav = encodeWavBuffer(mixed.buffer, 16);
          audioWavDataUrl = `data:audio/wav;base64,${wav.toString("base64")}`;
        }
      }
    // Note: handled: best-effort story audio embed falls back cleanly when decode deps unavailable
    } catch {
      audioWavDataUrl = undefined;
    }
  }

  let scene3dGlbBase64: string | undefined;
  if (embedAssets && options.include3d !== false && has3dClips(composition)) {
    try {
      const scene = await extractCompositionScene3d(
        composition,
        options.rootDir ?? process.cwd(),
        options.mediaDir ?? "media",
      );
      scene3dGlbBase64 = exportSceneToGlb(scene).toString("base64");
    // Note: handled: best-effort 3D embed leaves 2D poster player intact if scene extraction fails
    } catch {
      scene3dGlbBase64 = undefined;
    }
  }

  const html = renderStoryDocument({
    title: options.title || composition.name || "Cinecode Interactive Story",
    width: composition.width,
    height: composition.height,
    fps,
    totalFrames,
    background: resolveBackground(composition),
    author: options.author,
    watermarkText: options.watermark ? "Cinecode Review" : undefined,
    tracks: summarizeTracks(composition),
    frames,
    audioWavDataUrl,
    scene3dGlbBase64,
  });

  return {
    html,
    bytes: Buffer.byteLength(html, "utf8"),
    frameCount: frames.length,
    hasAudio: audioWavDataUrl !== undefined,
    has3d: scene3dGlbBase64 !== undefined,
  };
}
