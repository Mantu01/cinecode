import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { compositionTotalFrames } from "../core/time/index.js";
import type { Clip, Composition, DataVizClip, SubtitleClip } from "../core/types/index.js";
import { pendingDegradations } from "../errors/degradations.js";
import { isPathInside, resolveRealPathOrAncestor } from "../media/paths.js";
import { detectSubtitleFormat, parseSubtitleText } from "../subtitles/load.js";
import type { SubtitleEntry } from "../subtitles/parser.js";
import type { PreviewServerContext } from "./server-types.js";
import type { DevNode } from "./types.js";
import { poseSkeletonTransforms, type Pose, type Skeleton } from "../renderer/skeleton.js";
export { buildNodeSceneState } from "./studio-scene-meta.js";

function collectClipsRecursive(clips: readonly Clip[], out: Clip[]): void {
  for (const clip of clips) {
    out.push(clip);
    if (clip.type === "group") collectClipsRecursive(clip.children, out);
    else if (clip.type === "scene" && clip.timeline) {
      for (const tr of clip.timeline.tracks) collectClipsRecursive(tr.clips as readonly Clip[], out);
    }
  }
}

function statFingerprint(filePath: string): string {
  try {
    const st = statSync(filePath);
    return `${st.size}:${Math.round(st.mtimeMs)}`;
  // Note: handled: unreadable media file contributes no fingerprint
  } catch {
    return "0:0";
  }
}

interface AnimeMeta {
  readonly cadence: number;
  readonly cel: string | null;
  readonly phoneme: string | null;
  readonly hasCamera2d: boolean;
  readonly hasBones: boolean;
}

function readAnimeMeta(clips: readonly Clip[], comp?: Composition, frame = 0): AnimeMeta & {
  readonly compWidth?: number;
  readonly compHeight?: number;
  readonly frame?: number;
  readonly bounds?: ReadonlyArray<{ readonly id: string; readonly name: string; readonly x: number; readonly y: number; readonly width: number; readonly height: number; readonly pivotX: number; readonly pivotY: number; readonly rotation: number }>;
  readonly bones?: ReadonlyArray<{ readonly id: string; readonly name: string; readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number }>;
  readonly cameraBoxes?: ReadonlyArray<{ readonly id: string; readonly name: string; readonly x: number; readonly y: number; readonly width: number; readonly height: number; readonly zoom: number; readonly rotation: number }>;
} {
  let cadence = 1;
  let cel: string | null = null;
  let phoneme: string | null = null;
  let hasCamera2d = false;
  let hasBones = false;
  const bounds: Array<{ id: string; name: string; x: number; y: number; width: number; height: number; pivotX: number; pivotY: number; rotation: number }> = [];
  const bones: Array<{ id: string; name: string; x1: number; y1: number; x2: number; y2: number }> = [];
  const cameraBoxes: Array<{ id: string; name: string; x: number; y: number; width: number; height: number; zoom: number; rotation: number }> = [];
  const fps = Math.max(1, comp?.fps ?? 30);
  const timeSec = Math.max(0, frame) / fps;
  const cw = comp?.width ?? 1920;
  const ch = comp?.height ?? 1080;

  for (let i = 0; i < clips.length; i += 1) {
    const clip = clips[i]!;
    const rec = clip as unknown as Record<string, unknown>;
    const start = Number(rec.start ?? 0);
    const dur = typeof rec.duration === "number" ? rec.duration : (typeof rec.end === "number" ? Math.max(0, rec.end - start) : Number.POSITIVE_INFINITY);
    const active = timeSec >= start && timeSec < start + dur;
    const clipId = typeof rec.id === "string" ? rec.id : (typeof rec.name === "string" ? rec.name : `${clip.type}-${i}`);
    const clipName = typeof rec.name === "string" ? rec.name : clip.type;

    if (rec.type === "cel" || rec.type === "drawing") {
      cel = clipName;
      const hold = rec.cadence ?? rec.hold;
      if (hold === 2 || hold === "on2" || rec.onTwos === true) cadence = 2;
      else if (hold === 3 || hold === "on3" || rec.onThrees === true) cadence = 3;
    }
    if (typeof rec.phoneme === "string") phoneme = rec.phoneme;
    else if (typeof rec.viseme === "string") phoneme = rec.viseme;
    else if (typeof rec.mouthShape === "string") phoneme = rec.mouthShape;
    if (rec.camera2d || rec.type === "camera2d") {
      hasCamera2d = true;
      if (active) {
        const cam = (typeof rec.camera2d === "object" && rec.camera2d ? rec.camera2d : rec) as Record<string, unknown>;
        const zoom = typeof cam.zoom === "number" && cam.zoom > 0 ? cam.zoom : 1;
        const bw = cw / zoom;
        const bh = ch / zoom;
        const cx = typeof cam.x === "number" ? cam.x : cw / 2;
        const cy = typeof cam.y === "number" ? cam.y : ch / 2;
        cameraBoxes.push({ id: clipId, name: clipName, x: cx - bw / 2, y: cy - bh / 2, width: bw, height: bh, zoom, rotation: typeof cam.rotation === "number" ? cam.rotation : 0 });
      }
    }
    if (rec.pivot || rec.bones || rec.skeleton) {
      hasBones = true;
      if (active) {
        if (Array.isArray(rec.skeleton) && rec.skeleton.length > 0) {
          const solved = poseSkeletonTransforms(rec.skeleton as Skeleton, (rec.pose as Pose | undefined) ?? {}, {
            x: typeof rec.x === "number" ? rec.x : 0,
            y: typeof rec.y === "number" ? rec.y : 0,
          });
          for (const [bName, tr] of Object.entries(solved.worldTransforms)) {
            bones.push({ id: `${clipId}-${bName}`, name: bName, x1: tr.start.x, y1: tr.start.y, x2: tr.end.x, y2: tr.end.y });
          }
        } else {
          const rawBones = Array.isArray(rec.bones) ? rec.bones : (Array.isArray((rec.skeleton as { bones?: unknown[] } | undefined)?.bones) ? (rec.skeleton as { bones: unknown[] }).bones : []);
          for (let b = 0; b < rawBones.length; b += 1) {
            const bone = rawBones[b] as Record<string, unknown>;
            const x1 = typeof bone.x === "number" ? bone.x : (typeof bone.x1 === "number" ? bone.x1 : (typeof rec.x === "number" ? rec.x : cw / 2));
            const y1 = typeof bone.y === "number" ? bone.y : (typeof bone.y1 === "number" ? bone.y1 : (typeof rec.y === "number" ? rec.y : ch / 2));
            const len = typeof bone.length === "number" ? bone.length : 48;
            const ang = typeof bone.rotation === "number" ? (bone.rotation * Math.PI) / 180 : 0;
            const x2 = typeof bone.x2 === "number" ? bone.x2 : x1 + Math.cos(ang) * len;
            const y2 = typeof bone.y2 === "number" ? bone.y2 : y1 + Math.sin(ang) * len;
            bones.push({ id: typeof bone.id === "string" ? bone.id : `${clipId}-bone-${b}`, name: typeof bone.name === "string" ? bone.name : `bone-${b}`, x1, y1, x2, y2 });
          }
        }
      }
    }
    if (active && clip.type !== "camera2d") {
      const w = typeof rec.width === "number" ? rec.width : 120;
      const h = typeof rec.height === "number" ? rec.height : 120;
      const px = typeof rec.x === "number" ? rec.x : cw / 2 - w / 2;
      const py = typeof rec.y === "number" ? rec.y : ch / 2 - h / 2;
      const pivot = (rec.pivot && typeof rec.pivot === "object" ? rec.pivot : null) as { x?: number; y?: number } | null;
      bounds.push({
        id: clipId,
        name: clipName,
        x: px,
        y: py,
        width: w,
        height: h,
        pivotX: pivot && typeof pivot.x === "number" ? px + pivot.x : px + w / 2,
        pivotY: pivot && typeof pivot.y === "number" ? py + pivot.y : py + h / 2,
        rotation: typeof rec.rotation === "number" ? rec.rotation : 0,
      });
    }
  }
  return { cadence, cel, phoneme, hasCamera2d, hasBones, ...(comp ? { compWidth: cw, compHeight: ch, frame, bounds, bones, cameraBoxes } : {}) };
}

function readAudioRevision(comp: Composition, rootDir: string, mediaDir: string): string {
  const parts: string[] = [`p${comp.audioPlacements?.length ?? 0}`];
  const visit = (clips: readonly Clip[], depth: number): void => {
    for (const clip of clips) {
      if (clip.type === "scene" && clip.timeline) {
        for (const tr of clip.timeline.tracks) visit(tr.clips as readonly Clip[], depth + 1);
        continue;
      }
      if (clip.type !== "audio" && clip.type !== "sound" && clip.type !== "tts") continue;
      const rec = clip as unknown as Record<string, unknown>;
      const src = typeof rec.src === "string" ? rec.src : "";
      parts.push(`a${depth}:${src}:${statFingerprint(src ? resolve(rootDir, mediaDir, src) : "")}:${clip.start ?? 0}:${clip.duration ?? 0}`);
    }
  };
  for (const track of comp.rootTimeline.tracks) {
    parts.push(`t${track.kind}:${track.clips.length}`);
    visit(track.clips as readonly Clip[], 0);
  }
  return parts.join("|");
}

export interface SerializedDataVizSeries {
  readonly clipId: string;
  readonly name: string;
  readonly chartType: "bar" | "line" | "scatter";
  readonly labels: readonly string[];
  readonly series: readonly { readonly name: string; readonly values: readonly number[] }[];
  readonly palette: readonly string[];
  readonly unit: string;
  readonly xAxisLabel?: string;
  readonly yAxisLabel?: string;
  readonly start: number;
  readonly duration: number;
  readonly animDuration: number;
}

function serializeDataVizClip(clip: DataVizClip, clipId: string, name: string): SerializedDataVizSeries {
  const labels: string[] = [];
  const values: number[] = [];
  for (let i = 0; i < clip.data.length; i += 1) {
    const item = clip.data[i];
    if (typeof item === "number") {
      labels.push(String(i + 1));
      values.push(item);
    } else if (item && typeof item === "object") {
      labels.push(String(item.label ?? i + 1));
      values.push(Number(item.value ?? 0));
    }
  }
  const dur = typeof clip.duration === "number" ? clip.duration : 1;
  return {
    clipId,
    name,
    chartType: clip.chartType,
    labels,
    series: [{ name: clip.yAxisLabel || name || "Value", values }],
    palette: clip.colors ? [...clip.colors] : ["#38bdf8", "#f5b544", "#2ecc71"],
    unit: clip.yAxisLabel ?? "",
    ...(clip.xAxisLabel ? { xAxisLabel: clip.xAxisLabel } : {}),
    ...(clip.yAxisLabel ? { yAxisLabel: clip.yAxisLabel } : {}),
    start: Number(clip.start ?? 0),
    duration: dur,
    animDuration: typeof clip.animDuration === "number" ? clip.animDuration : dur,
  };
}

function parseClipSubtitles(
  clip: SubtitleClip,
  rootDir: string,
  mediaDir: string,
): readonly SubtitleEntry[] {
  const start = Number(clip.start ?? 0);
  const end = typeof clip.end === "number" ? clip.end : start + (typeof clip.duration === "number" ? clip.duration : 3);
  if (typeof clip.text === "string" && clip.text.trim().length > 0) {
    const trimmed = clip.text.trim();
    const looksStructured = trimmed.includes("-->") || trimmed.startsWith("WEBVTT") || /^\[Script Info\]/i.test(trimmed);
    if (looksStructured) {
      const fmt = trimmed.startsWith("WEBVTT") ? "vtt" : trimmed.includes("[Events]") ? "ass" : "srt";
      const parsed = parseSubtitleText(trimmed, fmt);
      if (parsed.length > 0) return parsed;
    }
    return [{ id: 1, startTime: start, endTime: end, text: trimmed, rawText: trimmed }];
  }
  if (clip.src && existsSync(rootDir)) {
    const realRoot = resolveRealPathOrAncestor(rootDir);
    const candA = resolve(rootDir, mediaDir, clip.src);
    const candB = resolve(rootDir, clip.src);
    const target = existsSync(candA) ? candA : candB;
    if (existsSync(target) && isPathInside(realRoot, resolveRealPathOrAncestor(target))) {
      try {
        const raw = readFileSync(target, "utf8");
        const parsed = parseSubtitleText(raw, detectSubtitleFormat(target));
        if (parsed.length > 0) return parsed;
      } catch {
        // Note: handled: unreadable subtitle source skipped safely in meta
      }
    }
  }
  return [];
}

/** Builds rich per-node metadata including tracks, subtitle cues, dataViz series, and bounds/outputs. */
export async function buildRichNodeMeta(context: PreviewServerContext, node: DevNode, frame = 0): Promise<Record<string, unknown>> {
  if (context.hmrEngine?.hasWorker() && !context.overrideComposition) {
    const workerMeta = await context.hmrEngine.getNodeMeta(node.id, frame);
    if (workerMeta) return workerMeta;
  }
  const comp = await context.resolveComposition(node);
  if (!comp) {
    return {
      node,
      composition: null,
      tracks: [],
      cameras: [],
      materials: [],
      lights: [],
      dataVizSeries: [],
      outputs: [],
      chapters: [],
      pages: 1,
      isSingleStill: node.kind === "image",
      audioBuses: null,
      audioRevision: "",
      anime: null,
      degradations: [],
    };
  }
  const cameras: unknown[] = [];
  const materials: unknown[] = [];
  const lights: unknown[] = [];
  const dataVizSeries: SerializedDataVizSeries[] = [];
  const rootDir = context.options.rootDir;
  const mediaDir = context.options.config.mediaDir ?? "./media";
  let hasAudioTrack = false;
  let hasVideoClip = false;

  const tracks = comp.rootTimeline.tracks.map((track, index) => {
    if (track.kind === "audio" && track.clips.length > 0) hasAudioTrack = true;
    const flatClips: Clip[] = [];
    collectClipsRecursive(track.clips as readonly Clip[], flatClips);
    for (const clip of flatClips) {
      if (clip.type === "video" || clip.type === "chromakey" || clip.type === "meshwarp") hasVideoClip = true;
      const rec = clip as unknown as Record<string, unknown>;
      const clipLabel = typeof rec.name === "string" ? rec.name : clip.type;
      if (rec.camera) cameras.push({ clip: clipLabel, camera: rec.camera });
      if (rec.cameras) cameras.push({ clip: clipLabel, cameras: rec.cameras, defaultCameraId: rec.defaultCameraId });
      if (rec.lighting) lights.push({ clip: clipLabel, lighting: rec.lighting });
      if (Array.isArray(rec.materialOverrides)) materials.push(...rec.materialOverrides);
    }
    return {
      index,
      id: track.name ?? `track-${index}`,
      name: track.name ?? `track-${index}`,
      kind: track.kind ?? "visual",
      muted: track.muted === true,
      volume: track.volume,
      opacity: track.opacity,
      blend: track.blend,
      clips: track.clips.map((c, clipIdx) => {
        const rec = c as unknown as Record<string, unknown>;
        const clipName = typeof rec.name === "string" ? rec.name : c.type;
        const clipId = (typeof rec.id === "string" ? rec.id : undefined) ?? clipName ?? `${c.type}-${clipIdx}`;
        const dataViz = c.type === "dataViz" ? serializeDataVizClip(c as DataVizClip, clipId, clipName) : undefined;
        if (dataViz) dataVizSeries.push(dataViz);
        const cues = c.type === "subtitle" || track.kind === "subtitle"
          ? parseClipSubtitles(c as SubtitleClip, rootDir, mediaDir)
          : undefined;
        const keyframes = Array.isArray(rec.keyframes) ? rec.keyframes : undefined;
        return {
          id: clipId,
          name: clipName,
          type: c.type,
          start: c.start ?? 0,
          duration: c.duration,
          end: c.end,
          ...(rec.x !== undefined ? { x: rec.x } : {}),
          ...(rec.y !== undefined ? { y: rec.y } : {}),
          ...(rec.width !== undefined ? { width: rec.width } : {}),
          ...(rec.height !== undefined ? { height: rec.height } : {}),
          ...(rec.opacity !== undefined ? { opacity: rec.opacity } : {}),
          ...(rec.blend !== undefined ? { blend: rec.blend } : {}),
          ...(keyframes ? { keyframesCount: keyframes.length, keyframes: keyframes.slice(0, 12) } : {}),
          ...(dataViz ? { dataViz } : {}),
          ...(cues && cues.length > 0 ? { cues } : {}),
          effects: "effects" in c ? c.effects : undefined,
        };
      }),
    };
  });

  const frames = Math.max(1, compositionTotalFrames(comp));
  const outList = comp.outputs ?? [];
  const isPdf = node.kind === "document" || outList.some((o) => o.format === "pdf") || context.options.config.render?.format === "pdf";
  const isSingleStill = !hasAudioTrack && (comp.audioPlacements?.length ?? 0) === 0 && !hasVideoClip && frames <= 1 && !isPdf;
  const flatClips: Clip[] = [];
  for (const track of comp.rootTimeline.tracks) collectClipsRecursive(track.clips as readonly Clip[], flatClips);

  return {
    node,
    composition: {
      name: comp.name,
      width: comp.width,
      height: comp.height,
      fps: comp.fps,
      duration: comp.duration ?? comp.contentDuration ?? 0,
      frames,
      background: comp.background,
      ...(comp.workArea ? { workArea: comp.workArea } : {}),
      ...(comp.markers ? { markers: comp.markers } : {}),
    },
    tracks,
    cameras,
    materials,
    lights,
    dataVizSeries,
    outputs: outList,
    chapters: comp.chapters ?? [],
    pages: frames,
    isSingleStill,
    audioRevision: readAudioRevision(comp, rootDir, mediaDir),
    anime: readAnimeMeta(flatClips, comp, frame),
    audioBuses: {
      sampleRate: comp.audio?.sampleRate ?? 48000,
      channels: comp.audio?.channels ?? 2,
      masterVolume: comp.audio?.masterVolume ?? 1,
      placements: comp.audioPlacements ?? [],
      sidechains: comp.audio?.sidechains ?? [],
    },
    degradations: pendingDegradations(),
  };
}
