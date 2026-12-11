import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { compositionTotalFrames } from "../core/time/index.js";
import type { Clip, DataVizClip, SubtitleClip } from "../core/types/index.js";
import { pendingDegradations } from "../errors/degradations.js";
import { isPathInside, resolveRealPathOrAncestor } from "../media/paths.js";
import { eulerToQuat, identityMatrix4, multiplyMatrices4, resolveCameraEye, trsMatrix4 } from "../model-3d/camera-math.js";
import { extractCompositionScene3d } from "../model-3d/export-scene-extract.js";
import { computeSkinMatrices } from "../model-3d/skeleton/skinning.js";
import type { Mat4 } from "../model-3d/skeleton/types.js";
import { detectSubtitleFormat, parseSubtitleText } from "../subtitles/load.js";
import type { SubtitleEntry } from "../subtitles/parser.js";
import type { PreviewServerContext } from "./server-types.js";
import type { DevNode } from "./types.js";

function collectClipsRecursive(clips: readonly Clip[], out: Clip[]): void {
  for (const clip of clips) {
    out.push(clip);
    if (clip.type === "group") collectClipsRecursive(clip.children, out);
  }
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
export async function buildRichNodeMeta(context: PreviewServerContext, node: DevNode): Promise<Record<string, unknown>> {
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

/** Evaluates frame-synced 3D node matrices (spin + hierarchy), camera eye, and skeletal pose at `frame`. */
export async function buildNodeSceneState(
  context: PreviewServerContext,
  node: DevNode,
  frame: number,
): Promise<Record<string, unknown> | null> {
  const comp = await context.resolveComposition(node);
  if (!comp) return null;
  const fps = comp.fps || 30;
  const time = fps > 0 ? frame / fps : 0;
  const scene = await extractCompositionScene3d(comp, context.options.rootDir, context.options.config.mediaDir ?? "./media");

  const animatedNodes: Array<{ index: number; name: string; matrix: number[]; spin?: readonly [number, number, number] }> = [];
  const visitNode = (nodeIdx: number, parentMat: Mat4): void => {
    const scNode = scene.nodes[nodeIdx];
    if (!scNode) return;
    let local: Mat4;
    if (scNode.matrix && scNode.matrix.length === 16) {
      local = new Float32Array(scNode.matrix);
    } else {
      let rot: readonly [number, number, number, number] = scNode.rotation ?? [0, 0, 0, 1];
      if (scNode.spin) rot = eulerToQuat(scNode.spin[0] * time, scNode.spin[1] * time, scNode.spin[2] * time);
      local = trsMatrix4(scNode.translation ?? [0, 0, 0], rot, scNode.scale ?? [1, 1, 1]);
    }
    const world = multiplyMatrices4(parentMat, local);
    animatedNodes.push({
      index: nodeIdx,
      name: scNode.name,
      matrix: [...world].map((n) => Number(n.toFixed(6))),
      ...(scNode.spin ? { spin: scNode.spin } : {}),
    });
    for (const childIdx of scNode.children ?? []) visitNode(childIdx, world);
  };

  for (const rootIdx of scene.rootNodes) visitNode(rootIdx, identityMatrix4());
  const firstCam = scene.cameras[0];
  const resolvedCam = resolveCameraEye(time, firstCam ? { position: [...firstCam.position], target: [...firstCam.target], fov: firstCam.fov } : undefined);

  let skeletalJoints = 0;
  if (scene.skeleton) {
    const clip = scene.skeleton.animClips.find((c) => c.name === scene.selectedClip) ?? scene.skeleton.animClips[0];
    skeletalJoints = computeSkinMatrices(scene.skeleton, { clip, time, loop: true }).size;
  }

  return {
    node: node.id,
    frame,
    time,
    fps,
    nodes: animatedNodes,
    cameras: scene.cameras.map((c, idx) => ({
      id: c.name || `cam-${idx + 1}`,
      name: c.name || `Camera ${idx + 1}`,
      position: c.position,
      target: c.target,
      fov: c.fov ?? Math.PI / 4,
    })),
    activeCamera: {
      eye: resolvedCam.eye,
      target: resolvedCam.target,
      up: resolvedCam.up,
    },
    skeletalJoints,
  };
}
