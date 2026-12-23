import type { Clip, Composition } from "../core/types/index.js";
import { allClips } from "../core/types/tracks.js";
import { compositionConversion, compositionTotalFrames } from "../core/time/index.js";
import { durationToSeconds as toSeconds } from "../core/time-input.js";
import { createSession, renderFrame } from "../renderer/engine.js";
import { join } from "node:path";
import { createMediaCache } from "../media/cache.js";
import { recordDegradation } from "../errors/degradations.js";
import { prepareTracks } from "../audio/prepare.js";
import { resolveAudioTrackContext } from "../audio/bus-mixer.js";
import { mixTracks } from "../audio/mixer.js";
import { encodeWav } from "../audio/muxer.js";
import { extractScene } from "../3d/export-obj.js";
import { exportGlb } from "../3d/export-glb.js";
import { escapeHtml } from "../shared/text.js";
import { storyScript } from "./story-script.js";
export { storyScript };

export interface StoryClipSummary {
  readonly id?: string;
  readonly type: string;
  readonly name?: string;
  readonly startSec: number;
  readonly endSec: number;
  readonly opacity?: number;
  readonly color?: string;
  readonly label?: string;
  readonly x?: number;
  readonly y?: number;
  readonly width?: number;
  readonly height?: number;
}

export interface StoryTrackSummary {
  readonly name: string;
  readonly kind: string;
  readonly clips: readonly StoryClipSummary[];
}

export interface StoryFramePoster {
  readonly index: number;
  readonly pngDataUrl: string;
}

export interface StoryTemplatePayload {
  readonly title: string;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly totalFrames: number;
  readonly background: string;
  readonly author?: string;
  readonly watermarkText?: string;
  readonly tracks: readonly StoryTrackSummary[];
  readonly frames: readonly StoryFramePoster[];
  readonly audioWavDataUrl?: string;
  readonly scene3dGlbBase64?: string;
}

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

export function renderStoryDocument(payload: StoryTemplatePayload): string {
  const titleEscaped = escapeHtml(payload.title);
  const authorBadge = payload.author ? ` | ${escapeHtml(payload.author)}` : "";
  const audioMarkup = payload.audioWavDataUrl
    ? `    <div class="audio-wrap"><audio id="storyAudio" controls preload="metadata" src="${payload.audioWavDataUrl}"></audio></div>`
    : "";
  const jsonPayload = JSON.stringify(payload).replaceAll("<", "\\u003c");
  return [
    "<!DOCTYPE html>",
    '<html lang="en">',
    "<head>",
    '  <meta charset="UTF-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1.0">',
    `  <title>${titleEscaped}</title>`,
    "  <style>",
    "    * { box-sizing: border-box; margin: 0; padding: 0; }",
    '    body { background: #0f1117; color: #e2e8f0; font-family: system-ui, -apple-system, sans-serif; display: flex; flex-direction: column; height: 100vh; overflow: hidden; }',
    "    header { height: 48px; background: #1a202c; border-bottom: 1px solid #2d3748; display: flex; align-items: center; justify-content: space-between; padding: 0 16px; font-size: 14px; font-weight: 600; }",
    "    .badge { background: #2563eb; color: #fff; padding: 2px 8px; border-radius: 4px; font-size: 11px; margin-left: 8px; }",
    "    main { flex: 1; display: flex; overflow: hidden; }",
    "    .stage { flex: 1; display: flex; align-items: center; justify-content: center; background: #0a0c10; position: relative; padding: 16px; }",
    "    canvas { max-width: 100%; max-height: 100%; box-shadow: 0 10px 30px rgba(0,0,0,0.7); border: 1px solid #2d3748; border-radius: 4px; cursor: crosshair; }",
    "    .sidebar { width: 320px; background: #141824; border-left: 1px solid #2d3748; display: flex; flex-direction: column; overflow-y: auto; }",
    "    .sidebar h3 { padding: 12px 16px; font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase; color: #94a3b8; border-bottom: 1px solid #2d3748; }",
    "    .track-list, .comment-list { padding: 8px 16px; display: flex; flex-direction: column; gap: 6px; }",
    "    .track-item { display: flex; align-items: center; justify-content: space-between; padding: 4px 0; font-size: 13px; cursor: pointer; }",
    "    .comment-item { background: #1e293b; color: #e2e8f0; border: 1px solid #334155; border-radius: 4px; padding: 6px 8px; font-size: 12px; text-align: left; cursor: pointer; }",
    "    .audio-wrap { padding: 8px 16px; border-bottom: 1px solid #2d3748; }",
    "    .audio-wrap audio { width: 100%; height: 32px; }",
    "    .controls { height: 84px; background: #1a202c; border-top: 1px solid #2d3748; display: flex; flex-direction: column; padding: 8px 16px; justify-content: center; gap: 8px; }",
    "    .timeline { width: 100%; height: 6px; accent-color: #38bdf8; cursor: pointer; }",
    "    .playback-bar { display: flex; align-items: center; justify-content: space-between; font-size: 13px; color: #94a3b8; }",
    "    .btn { background: #2563eb; color: #fff; border: none; padding: 5px 12px; border-radius: 4px; cursor: pointer; font-size: 12px; margin-right: 6px; }",
    "    .btn:hover { background: #3b82f6; }",
    "  </style>",
    "</head>",
    "<body>",
    "  <header>",
    `    <div><span>${titleEscaped}</span><span class="badge">Cinecode Story</span></div>`,
    `    <div>${payload.width}x${payload.height} @ ${payload.fps}fps${authorBadge}</div>`,
    "  </header>",
    "  <main>",
    '    <div class="stage" id="stage">',
    `      <canvas id="viewCanvas" width="${payload.width}" height="${payload.height}"></canvas>`,
    `      <canvas id="glCanvas" width="${payload.width}" height="${payload.height}" hidden></canvas>`,
    "    </div>",
    '    <aside class="sidebar">',
    audioMarkup,
    "      <h3>Tracks &amp; Layers</h3>",
    '      <div class="track-list" id="trackList"></div>',
    "      <h3>Review Pins</h3>",
    '      <div class="comment-list" id="commentList"></div>',
    "    </aside>",
    "  </main>",
    '  <div class="controls">',
    `    <input type="range" class="timeline" id="scrubber" min="0" max="${Math.max(0, payload.totalFrames - 1)}" value="0">`,
    '    <div class="playback-bar">',
    '      <div><button class="btn" id="playBtn">Play</button><button class="btn" id="view3dBtn" hidden>3D Orbit</button><span id="timecode" style="font-family:monospace;">0.00s</span></div>',
    `      <div>${payload.tracks.length} track(s)</div>`,
    "    </div>",
    "  </div>",
    `  <script type="application/json" id="cinecode-story-data">${jsonPayload}</script>`,
    `  <script>${storyScript()}</script>`,
    "</body>",
    "</html>",
  ].join("\n");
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
  const color = "fill" in clip && typeof clip.fill === "string" ? clip.fill : "color" in clip && typeof clip.color === "string" ? clip.color : undefined;
  const label = clip.type === "text"
    ? ("content" in clip && typeof clip.content === "string" ? clip.content : "text" in clip && typeof clip.text === "string" ? clip.text : undefined)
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
  if (totalFrames <= maxSamples) return Array.from({ length: totalFrames }, (_, i) => i);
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

export function bundleStoryHtml(composition: Composition, options: StoryBundleOptions = {}): string {
  return renderStoryDocument({
    title: options.title || composition.name || "Cinecode Interactive Story",
    width: composition.width,
    height: composition.height,
    fps: composition.fps || 30,
    totalFrames: Math.max(1, compositionTotalFrames(composition)),
    background: resolveBackground(composition),
    author: options.author,
    watermarkText: options.watermark ? "Cinecode Review" : undefined,
    tracks: summarizeTracks(composition),
    frames: [],
  });
}

export async function buildStory(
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
    const session = createSession();
    try {
      for (const frameIdx of sampleIndices) {
        const rendered = await renderFrame(composition, frameIdx, options.seed ?? 0, { session, resolutionScale: posterScale });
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
      const mediaCache = createMediaCache(join(options.cacheDir, "media"));
      await mediaCache.initialize();
      try {
        const conversion = compositionConversion(composition);
        const tracks = [];
        for (const track of audioTracks) {
          const resolved = resolveAudioTrackContext(composition, track);
          const prepared = await prepareTracks(track.clips, {
            cache: mediaCache, sampleRate, channels, duration, stemCacheDir: options.cacheDir, conversion,
            trackNames: [track.name ?? "audio"], trackMuted: resolved.muted, trackSolo: resolved.solo,
            trackVolume: track.volume, trackBusId: resolved.busId,
          });
          tracks.push(...prepared);
        }
        if (tracks.length > 0) {
          const mixed = mixTracks(tracks, {
            sampleRate, channels, masterVolume: composition.audio?.masterVolume ?? 1, duration,
            sidechains: composition.audio?.sidechains, buses: composition.audio?.buses,
          });
          if (!mixed.report.silent && mixed.buffer.length > 0) {
            audioWavDataUrl = `data:audio/wav;base64,${encodeWav(mixed.buffer, 16).toString("base64")}`;
          }
        }
      } finally {
        mediaCache.close();
      }
    } catch (error) {
      recordDegradation({
        code: "CC5001",
        what: "story audio embed",
        reason: error instanceof Error ? error.message : String(error),
        instead: "exported story without embedded audio",
      });
      audioWavDataUrl = undefined;
    }
  }

  let scene3dGlbBase64: string | undefined;
  if (embedAssets && options.include3d !== false && has3dClips(composition)) {
    try {
      const scene = await extractScene(composition, options.rootDir ?? process.cwd(), options.mediaDir ?? "media");
      scene3dGlbBase64 = exportGlb(scene).toString("base64");
    } catch {
      // Note: handled: best-effort 3D embed leaves 2D player intact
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
