import { createConversion, durationToFrames } from "../../core/time/index.js";
import type { AudioClip, Clip, SoundClip, TtsClip, VisualClip } from "../../core/types/index.js";
import { parseDurationArgument, parseTimeArgument } from "../shared/shared.js";
export { summarizeCompositionInventory, type CompositionInventorySummary } from "./inspect-inventory.js";

/** Converts a manifest clip duration value to frames. */
export function manifestClipDurationFrames(value: unknown, fps: number): number {
  if (typeof value === "number") return Math.round(value * fps);
  return parseTimeArgument(String(value), fps);
}

function formatTimecode(frame: number, fps: number): string {
  const totalSeconds = frame / fps;
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = Math.floor(totalSeconds % 60);
  const frames = Math.round((totalSeconds % 1) * fps);
  return [hours, minutes, seconds, frames].map((v) => v.toString().padStart(2, "0")).join(":");
}

export function getClipStartFrame(clip: Clip, fps: number): number {
  const start = clip.start ?? 0;
  return typeof start === "number" ? Math.round(start * fps) : parseTimeArgument(start, fps);
}

export function getClipEndFrame(clip: Clip, fps: number, compositionDuration?: number | string): number {
  if (clip.end !== undefined) {
    return typeof clip.end === "number" ? Math.round(clip.end * fps) : parseTimeArgument(clip.end, fps);
  }
  if (clip.duration !== undefined) {
    return getClipStartFrame(clip, fps) + manifestClipDurationFrames(clip.duration, fps);
  }
  if (compositionDuration) {
    return durationToFrames(parseDurationArgument(compositionDuration, fps), createConversion(fps));
  }
  return getClipStartFrame(clip, fps) + 1;
}

function visualSummaryLabel(clip: VisualClip): string {
  switch (clip.type) {
    case "video": return `video "${clip.src}"`;
    case "image": return `image "${clip.src}"`;
    case "solid": return `solid ${typeof clip.color === "string" ? clip.color : clip.color.type}`;
    case "text": return `text "${clip.content.slice(0, 30)}${clip.content.length > 30 ? "..." : ""}"`;
    case "shape": return `shape ${clip.shapeType}`;
    case "component": return `component ${clip.ref}`;
    case "group": return `group (${clip.children.length} children)`;
    case "scene": return `scene ${clip.ref}`;
    case "adjustment": return `adjustment (${clip.effects?.length ?? 0} effects)`;
    case "subtitle": return `subtitle "${clip.src}"`;
    case "model3d": return `model3d "${clip.src}" (${clip.materialOverrides?.length ?? 0} material overrides)`;
    case "text3d": return `text3d "${clip.content.slice(0, 30)}" (depth=${clip.extrusionDepth ?? 10})`;
    case "svg": return clip.src ? `svg "${clip.src}"` : "svg (inline)";
    case "particle": return `particle (emit=${clip.params.emitRate}/s, life=${clip.params.lifetime}s)`;
    case "noise": return `noise (${clip.params.kind} ${clip.params.dimensions}D, scale=${clip.params.scale})`;
    case "audioVisualizer": return `audioVisualizer (${clip.vizType} -> ${clip.trackRef})`;
    case "dataViz": return `dataViz (${clip.chartType}, ${clip.data.length} pts)`;
    case "gradient-mesh": return `gradient-mesh (${clip.gridCols}x${clip.gridRows}, ${clip.anchors.length} anchors)`;
    case "meshwarp": return `meshwarp "${clip.src}" (${clip.cols}x${clip.rows})`;
    case "sticker": return `sticker ${clip.emoji} (${clip.size}px)`;
    case "chromakey": return `chromakey "${clip.src}" (key=${clip.keyColor ?? "auto"})`;
    case "multiCamera": return `multiCamera "${clip.src}" (${Object.keys(clip.cameras).length} cams, ${clip.switches?.length ?? 0} switches)`;
    case "canvas": return `canvas ${clip.id ?? clip.module ?? (clip.draw ? "inline" : "procedural")}`;
    case "cel": return `cel (${clip.frames?.length ?? clip.cues?.length ?? 0} cels)`;
    case "camera2d": return `camera2d (zoom=${clip.zoom ?? 1})`;
  }
}

export function describeVisualClip(clip: VisualClip, fps: number, compositionDuration?: number | string): string[] {
  const startFrame = getClipStartFrame(clip, fps);
  const endFrame = getClipEndFrame(clip, fps, compositionDuration);
  const timeRange = `[${formatTimecode(startFrame, fps)} \u2013 ${formatTimecode(endFrame, fps)}]`;
  const lines = [`  ${timeRange} ${visualSummaryLabel(clip)} (${endFrame - startFrame} frames)`];

  if (clip.effects && clip.effects.length > 0) {
    const effectsDesc = clip.effects.map((e) => {
      const params = Object.entries(e.params ?? {}).map(([k, v]) => (
        typeof v === "object" && v && "keyframes" in v ? `${k}: animated` : `${k}: ${v}`
      )).join(", ");
      return `${e.name}(${params})`;
    }).join(", ");
    lines.push(`    Effects: ${effectsDesc}`);
  }
  if (clip.transform) {
    const t = clip.transform;
    const parts = [
      t.x !== undefined ? `x=${t.x}` : "",
      t.y !== undefined ? `y=${t.y}` : "",
      t.scaleX !== undefined ? `scaleX=${t.scaleX}` : "",
      t.scaleY !== undefined ? `scaleY=${t.scaleY}` : "",
      t.rotation !== undefined ? `rotation=${t.rotation}` : "",
      t.anchor !== undefined ? `anchor=${t.anchor}` : "",
    ].filter(Boolean);
    if (parts.length > 0) lines.push(`    Transform: ${parts.join(" ")}`);
  }
  return lines;
}

export function describeAudioClip(
  clip: AudioClip | SoundClip | TtsClip,
  fps: number,
  compositionDuration?: number | string,
): string[] {
  const startFrame = getClipStartFrame(clip, fps);
  const endFrame = getClipEndFrame(clip, fps, compositionDuration);
  const duration = endFrame - startFrame;
  const samples = Math.round((duration / fps) * 48000);
  const timeRange = `[${formatTimecode(startFrame, fps)} \u2013 ${formatTimecode(endFrame, fps)}]`;
  const desc = clip.type === "audio"
    ? `audio "${clip.src}"`
    : clip.type === "sound"
      ? `sound:${clip.ref}`
      : `tts "${clip.text.slice(0, 30)}" (${clip.engine ?? "system"})`;
  const lines = [`  ${timeRange} ${desc} (${duration} frames, ${samples} samples)`];
  if (clip.volume !== undefined) lines.push(`    Volume: ${clip.volume}`);
  return lines;
}

export function serializeClipMetadata(
  clip: Clip,
  fps: number,
  compositionDuration?: number | string,
): Record<string, unknown> {
  const base = {
    start: clip.start,
    end: clip.end,
    startFrame: getClipStartFrame(clip, fps),
    endFrame: getClipEndFrame(clip, fps, compositionDuration),
    type: clip.type,
  };
  switch (clip.type) {
    case "video": case "image": case "subtitle": case "chromakey":
      return { ...base, src: clip.src };
    case "audio":
      return { ...base, src: clip.src, stem: clip.stem, spatial: Boolean(clip.position3d), sidechainFrom: clip.sidechainFrom };
    case "text":
      return { ...base, content: clip.content, fontFamily: clip.fontFamily, fontSize: clip.fontSize };
    case "sound":
      return { ...base, ref: clip.ref, params: clip.params };
    case "tts":
      return { ...base, text: clip.text, voice: clip.voice, engine: clip.engine, language: clip.language };
    case "component": case "scene":
      return { ...base, ref: clip.ref };
    case "shape":
      return { ...base, shapeType: clip.shapeType };
    case "solid":
      return { ...base, color: clip.color };
    case "group":
      return { ...base, children: clip.children.length };
    case "adjustment":
      return { ...base, effects: clip.effects?.length ?? 0 };
    case "model3d":
      return { ...base, src: clip.src, camera: clip.camera, lighting: clip.lighting, materialOverrides: clip.materialOverrides?.length ?? 0, animation: clip.animation };
    case "text3d":
      return { ...base, content: clip.content, fontFamily: clip.fontFamily, fontSize: clip.fontSize, extrusionDepth: clip.extrusionDepth, bevel: clip.bevel };
    case "multiCamera":
      return { ...base, src: clip.src, cameras: Object.keys(clip.cameras), switches: clip.switches?.length ?? 0, defaultCameraId: clip.defaultCameraId, materialOverrides: clip.materialOverrides?.length ?? 0, lighting: clip.lighting };
    case "svg":
      return { ...base, src: clip.src, inline: Boolean(clip.content), width: clip.width, height: clip.height };
    case "particle":
      return { ...base, emitRate: clip.params.emitRate, lifetime: clip.params.lifetime, emitterShape: clip.params.emitterShape, seed: clip.seed };
    case "noise":
      return { ...base, kind: clip.params.kind, dimensions: clip.params.dimensions, scale: clip.params.scale, outputType: clip.params.outputType };
    case "audioVisualizer":
      return { ...base, trackRef: clip.trackRef, vizType: clip.vizType, barCount: clip.barCount, frequencyScale: clip.frequencyScale };
    case "dataViz":
      return { ...base, chartType: clip.chartType, dataPoints: clip.data.length, xAxisLabel: clip.xAxisLabel, yAxisLabel: clip.yAxisLabel };
    case "gradient-mesh":
      return { ...base, gridCols: clip.gridCols, gridRows: clip.gridRows, anchors: clip.anchors.length };
    case "meshwarp":
      return { ...base, src: clip.src, cols: clip.cols, rows: clip.rows, warpPoints: clip.warpPoints?.length ?? 0, animated: clip.animated };
    case "sticker":
      return { ...base, emoji: clip.emoji, size: clip.size, font: clip.font };
    case "canvas":
      return { ...base, id: clip.id, module: clip.module, exportName: clip.exportName, hasDraw: typeof clip.draw === "function", width: clip.width, height: clip.height, seed: clip.seed };
    case "cel":
      return { ...base, playMode: clip.playMode, frames: clip.frames?.length ?? 0, cues: clip.cues?.length ?? 0, index: clip.index };
    case "camera2d":
      return { ...base, x: clip.x, y: clip.y, zoom: clip.zoom, rotation: clip.rotation, priority: clip.priority };
  }
}
