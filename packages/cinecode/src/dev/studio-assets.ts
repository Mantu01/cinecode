import { existsSync, readFileSync } from "node:fs";
import { extname, isAbsolute, resolve } from "node:path";
import { streamMixer } from "../audio/mixer.js";
import { resolveAudioTrackContext } from "../audio/bus-mixer.js";
import { prepareTracks } from "../audio/prepare.js";
import { createSilentBuffer } from "../audio/synth/index.js";
import type { AudioBuffer } from "../audio/types.js";
import { compositionConversion, compositionTotalFrames } from "../core/time/index.js";
import type { AudioClip, Clip, Composition, SoundClip, TtsClip } from "../core/types/index.js";
import { resolveAudioBuffer } from "../manifest/index.js";
import { createMediaCache } from "../media/cache.js";
import { isPathInside, resolveRealPathOrAncestor } from "../media/paths.js";
import { appendVectorPage, vectorPdf, PdfDocumentBuilder } from "../formats/pdf.js";
import { extractScene } from "../3d/export-obj.js";
import { exportGlb } from "../3d/export-glb.js";
import type { PreviewServerContext } from "./server-types.js";
import { buildRichNodeMeta } from "./studio-meta.js";
import type { DevNode } from "./types.js";

export type StudioGlbSerializer = (composition: Composition, node: DevNode) => Promise<Buffer | null>;

let customGlbSerializer: StudioGlbSerializer | null = null;

export function registerStudioGlbSerializer(serializer: StudioGlbSerializer | null): void {
  customGlbSerializer = serializer;
}

export function sliceAudioBuffer(buffer: AudioBuffer, startSec?: number, durationSec?: number): AudioBuffer {
  const start = startSec !== undefined && Number.isFinite(startSec) && startSec > 0
    ? Math.min(buffer.length, Math.round(startSec * buffer.sampleRate))
    : 0;
  const maxAvail = Math.max(0, buffer.length - start);
  const length = durationSec !== undefined && Number.isFinite(durationSec) && durationSec > 0
    ? Math.min(maxAvail, Math.round(durationSec * buffer.sampleRate))
    : maxAvail;
  if (start === 0 && length === buffer.length) return buffer;
  const data = new Float32Array(length * buffer.channels);
  data.set(buffer.data.subarray(start * buffer.channels, (start + length) * buffer.channels));
  return { sampleRate: buffer.sampleRate, channels: buffer.channels, length, data };
}

export async function resolveNodeAudioBuffer(context: PreviewServerContext, node: DevNode): Promise<AudioBuffer> {
  if (node.kind === "audio" || node.manifestKind === "audio") {
    return resolveAudioBuffer(context.projectSnapshot, node.id);
  }
  const comp = await context.resolveComposition(node);
  const sampleRate = comp?.audio?.sampleRate ?? context.options.config.audio?.sampleRate ?? 48000;
  const channels = (comp?.audio?.channels ?? context.options.config.audio?.channels ?? 2) as 1 | 2;
  const rawDur = comp?.duration !== undefined ? Number(comp.duration) : comp?.contentDuration ?? 1;
  const duration = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 1;

  if (!comp) return createSilentBuffer(sampleRate, channels, 1);
  const audioTracks = comp.rootTimeline.tracks.filter((t) => t.kind === "audio" && t.clips.length > 0);
  const nestedAudio: (AudioClip | SoundClip | TtsClip)[] = [];
  const collectNestedAudio = (clips: readonly Clip[], offset: number): void => {
    for (const clip of clips) {
      if (clip.type === "group") {
        collectNestedAudio(clip.children, offset);
      } else if (clip.type === "scene" && clip.timeline) {
        const sceneOffset = offset + Number(clip.start ?? 0);
        for (const nestedTrack of clip.timeline.tracks) {
          if (nestedTrack.kind !== "audio" || nestedTrack.muted) continue;
          for (const nestedClip of nestedTrack.clips) {
            if (nestedClip.type !== "audio" && nestedClip.type !== "sound" && nestedClip.type !== "tts") continue;
            nestedAudio.push({ ...(nestedClip as AudioClip), start: sceneOffset + Number(nestedClip.start ?? 0) } as AudioClip);
          }
        }
      }
    }
  };
  for (const track of comp.rootTimeline.tracks) collectNestedAudio(track.clips as readonly Clip[], 0);
  if (audioTracks.length === 0 && nestedAudio.length === 0) return createSilentBuffer(sampleRate, channels, duration);

  const cache = context.readOnly && context.memoryCache
    ? (context.memoryCache as unknown as ReturnType<typeof createMediaCache>)
    : createMediaCache(resolve(context.options.rootDir, context.options.config.cacheDir ?? ".cinecode/cache", "media"));
  await cache.initialize();
  const conversion = compositionConversion(comp);
  const trackNames = audioTracks.map((t, i) => t.name ?? `audio-${i}`);
  const prepared = [];
  if (nestedAudio.length > 0) {
    prepared.push(...await prepareTracks(nestedAudio, {
      cache,
      sampleRate,
      channels,
      duration,
      trackMuted: false,
      conversion,
      trackNames: [...trackNames, "scene-audio"],
    }));
  }
  for (const track of audioTracks) {
    const audioClips = track.clips as readonly (AudioClip | SoundClip | TtsClip)[];
    const resolved = resolveAudioTrackContext(comp, track);
    prepared.push(...await prepareTracks(audioClips, {
      cache,
      sampleRate,
      channels,
      duration,
      trackMuted: resolved.muted,
      trackSolo: resolved.solo,
      trackVolume: track.volume,
      trackBusId: resolved.busId,
      conversion,
      trackNames,
    }));
  }
  if (prepared.length === 0) return createSilentBuffer(sampleRate, channels, duration);

  const mixer = streamMixer(prepared, {
    sampleRate,
    channels,
    masterVolume: comp.audio?.masterVolume ?? 1,
    duration,
    sidechains: comp.audio?.sidechains,
    buses: comp.audio?.buses,
  });
  const totalFrames = Math.max(1, Math.round(duration * sampleRate));
  const data = new Float32Array(totalFrames * channels);
  let cursor = 0;
  mixer.streamBlocksSync((block, frames) => {
    const count = Math.min(frames * channels, data.length - cursor);
    if (count > 0) {
      data.set(block.subarray(0, count), cursor);
      cursor += count;
    }
  });
  return { sampleRate, channels, length: totalFrames, data };
}

function collectClipsRecursive(clips: readonly Clip[], out: Clip[]): void {
  for (const clip of clips) {
    out.push(clip);
    if (clip.type === "group") collectClipsRecursive(clip.children, out);
  }
}

export async function buildNodeMeta(context: PreviewServerContext, node: DevNode, frame?: number): Promise<Record<string, unknown>> {
  return buildRichNodeMeta(context, node, frame);
}

export async function resolveNodeGlb(context: PreviewServerContext, node: DevNode): Promise<Buffer | null> {
  const comp = await context.resolveComposition(node);
  if (!comp) return null;
  if (customGlbSerializer) {
    const exported = await customGlbSerializer(comp, node);
    if (exported) return exported;
  }

  const all: Clip[] = [];
  for (const track of comp.rootTimeline.tracks) collectClipsRecursive(track.clips as readonly Clip[], all);
  const threeDClips = all.filter((c) => c.type === "model3d" || c.type === "text3d" || c.type === "multiCamera");
  if (threeDClips.length === 0 && node.kind !== "3d") return null;

  const mediaRoot = resolve(context.options.rootDir, context.options.config.mediaDir ?? "./media");
  const realRoot = resolveRealPathOrAncestor(context.options.rootDir);
  for (const c of threeDClips) {
    if ((c.type === "model3d" || c.type === "multiCamera") && extname(c.src).toLowerCase() === ".glb") {
      const candidate = isAbsolute(c.src) ? c.src : resolve(mediaRoot, c.src);
      const fromRoot = isAbsolute(c.src) ? candidate : resolve(context.options.rootDir, c.src);
      const target = existsSync(candidate) ? candidate : fromRoot;
      if (existsSync(target) && isPathInside(realRoot, resolveRealPathOrAncestor(target))) {
        return readFileSync(target);
      }
    }
  }

  const scene = await extractScene(comp, context.options.rootDir, context.options.config.mediaDir ?? "./media");
  return exportGlb(scene);
}

export async function renderNodePdfBuffer(context: PreviewServerContext, node: DevNode, frame: number): Promise<Buffer | null> {
  const comp = await context.resolveComposition(node);
  if (!comp) return null;
  const vec = await vectorPdf(comp, frame, { width: comp.width, height: comp.height });
  if (vec) return vec;
  const builder = await PdfDocumentBuilder.create({ width: comp.width, height: comp.height, title: comp.name });
  try {
    const preview = await context.producePreview(node, frame, { scale: 1, effectsMode: "full", format: "png", overrideComposition: context.overrideComposition });
    await builder.addPngFrame(preview.buffer);
  // Note: handled: incomplete studio composition falls back to vector PDF layers
  } catch {
    await appendVectorPage(builder.document, comp, frame, { width: comp.width, height: comp.height });
  }
  return (await builder.finish()).buffer;
}

const pdfPageCache = new WeakMap<object, Map<number, { readonly buffer: Buffer; readonly totalPages: number; readonly width: number; readonly height: number }>>();

export async function renderNodePdfPageBuffer(
  context: PreviewServerContext,
  node: DevNode,
  pageIndex: number,
): Promise<{ readonly buffer: Buffer; readonly totalPages: number; readonly width: number; readonly height: number } | null> {
  const comp = await context.resolveComposition(node);
  if (!comp) return null;
  const totalPages = Math.max(1, compositionTotalFrames(comp));
  if (pageIndex < 0 || pageIndex >= totalPages) return null;
  let pages = pdfPageCache.get(comp);
  const cached = pages?.get(pageIndex);
  if (cached) return cached;
  const preview = await context.producePreview(node, pageIndex, {
    scale: 1,
    effectsMode: "full",
    format: "png",
    overrideComposition: context.overrideComposition,
  });
  const result = {
    buffer: preview.buffer,
    totalPages,
    width: preview.width ?? comp.width,
    height: preview.height ?? comp.height,
  };
  if (!pages) {
    pages = new Map();
    pdfPageCache.set(comp, pages);
  }
  if (pages.size >= 24) {
    const firstKey = pages.keys().next().value;
    if (firstKey !== undefined) pages.delete(firstKey);
  }
  pages.set(pageIndex, result);
  return result;
}

