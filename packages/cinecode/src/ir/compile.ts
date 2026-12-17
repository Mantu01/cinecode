import { adjustment, audio, celClip, composition, group, image, shape, solid, text, timeline, track, video } from "../core/index.js";
import { resolveAngleViewKey } from "../core/define/angles.js";
import { expandComponentClip, listComponentDefs } from "../core/define/component-expand.js";
import { isAudioClip, type CharacterEntry, type Clip, type ComponentClip, type Composition, type AudioClip, type SoundClip, type Timeline, type TtsClip, type VisualClip, type AnyTrack } from "../core/types/index.js";
import { resolveSizePreset } from "../core/units.js";
import { createError, ErrorCode } from "../errors/index.js";
import { planAudioSidechains } from "./passes/audio.js";
import type { AirDocument, AirLeafNode, AirNode } from "./schema.js";
import {
  AIR_PASS_PIPELINE,
  assertValidLoweredComposition,
  buildCommonProps,
  resolveAudio,
  resolveEdits,
  resolveLayout,
  resolveTime,
  resolveTransitions,
  resolveUnits,
  runAirPasses,
  type AirCompileOptions,
  type AirCompilerPass,
} from "./compile-pipeline.js";
export {
  AIR_PASS_PIPELINE,
  resolveAudio,
  resolveEdits,
  resolveLayout,
  resolveTime,
  resolveTransitions,
  resolveUnits,
  type AirCompileOptions,
  type AirCompilerPass,
};
export type { CharacterEntry };
import {
  lowerAdvancedLeaf,
  lowerAirMarkers,
  lowerAirTrackList,
  resolveAirSeconds,
} from "./lower-advanced.js";

const resolveSeconds = resolveAirSeconds;

function lowerLeaf(
  node: AirLeafNode,
  fps: number,
  compSize: { width: number; height: number },
  compileOptions?: AirCompileOptions,
  compTotalDuration?: number,
): Clip {
  const duration = resolveSeconds(node.for ?? node.duration, fps, 5);
  const common = buildCommonProps(node, fps, duration, compileOptions);
  const { start } = common;

  switch (node.type) {
    case "solid":
      return solid(node.color, {
        ...common,
        width: typeof node.width === "number" ? node.width : compSize.width,
        height: typeof node.height === "number" ? node.height : compSize.height,
      });
    case "text":
      return text(node.text, node.fontSize ?? 48, {
        ...common,
        ...(node.fontFamily ? { fontFamily: node.fontFamily } : {}),
        ...(node.color ? { fill: node.color } : {}),
        ...(node.textAlign ? { align: node.textAlign } : {}),
        ...(node.lang ? { lang: node.lang } : {}),
        ...(node.maxWidth !== undefined ? { maxWidth: node.maxWidth } : {}),
      });
    case "shape": {
      const isGradientFill = typeof node.fill === "object";
      return shape(node.shape, {
        ...common,
        ...(typeof node.width === "number" ? { width: node.width } : isGradientFill ? { width: compSize.width } : {}),
        ...(typeof node.height === "number" ? { height: node.height } : isGradientFill ? { height: compSize.height } : {}),
        ...(node.radius !== undefined ? { radius: node.radius } : {}),
        ...(node.d !== undefined ? { d: node.d } : {}),
        ...(node.morphKeyframes !== undefined
          ? {
              morphKeyframes: node.morphKeyframes.map((mk) => ({
                ...mk,
                at: resolveSeconds(mk.at, fps, 0),
              })),
            }
          : {}),
        ...(node.fill ? { fill: node.fill } : {}),
        ...(node.stroke ? { stroke: { color: node.stroke, width: node.strokeWidth ?? 1 } } : {}),
      });
    }
    case "image":
      return image(node.src, {
        ...common,
        ...(typeof node.width === "number" ? { width: node.width } : {}),
        ...(typeof node.height === "number" ? { height: node.height } : {}),
      });
    case "video":
      return video(node.src, {
        ...common,
        ...(typeof node.width === "number" ? { width: node.width } : {}),
        ...(typeof node.height === "number" ? { height: node.height } : {}),
        ...(node.volume !== undefined ? { volume: node.volume } : {}),
        ...(node.trimStart !== undefined ? { trimStart: resolveSeconds(node.trimStart, fps, 0) } : {}),
        ...(node.trimEnd !== undefined ? { trimEnd: resolveSeconds(node.trimEnd, fps, 0) } : {}),
        ...(node.speed !== undefined ? { speed: node.speed } : {}),
        ...(common.timeRemap !== undefined ? { timeRemap: common.timeRemap } : {}),
      });
    case "adjustment":
      return adjustment({
        ...common,
        ...(typeof node.width === "number" ? { width: node.width } : {}),
        ...(typeof node.height === "number" ? { height: node.height } : {}),
        ...(node.scope !== undefined ? { scope: node.scope } : {}),
      });
    case "audio": {
      const trimStartVal = node.offset ?? (typeof node.trim === "object" ? node.trim.start : undefined);
      const trimEndVal = typeof node.trim === "object" ? node.trim.end : undefined;
      const fadeObj = typeof node.fade === "object" ? node.fade : undefined;
      const fadeAll = node.fade !== undefined && typeof node.fade !== "object" ? node.fade : undefined;
      const fadeInVal = node.fadeIn ?? fadeObj?.in ?? fadeAll;
      const fadeOutVal = node.fadeOut ?? fadeObj?.out ?? fadeAll;
      return audio(node.src, {
        start,
        duration,
        ...(node.id ? { name: node.id } : {}),
        ...(node.volume !== undefined ? { volume: node.volume } : {}),
        ...(node.pan !== undefined ? { pan: node.pan } : {}),
        ...(node.muted !== undefined ? { muted: node.muted } : {}),
        ...(node.busId !== undefined ? { busId: node.busId } : {}),
        ...(common.timeRemap !== undefined ? { timeRemap: common.timeRemap } : {}),
        ...(node.loop !== undefined ? { loop: Boolean(node.loop) } : {}),
        ...(node.speed !== undefined ? { speed: node.speed } : {}),
        ...(trimStartVal !== undefined ? { trimStart: resolveSeconds(trimStartVal, fps, 0) } : {}),
        ...(trimEndVal !== undefined ? { trimEnd: resolveSeconds(trimEndVal, fps, 0) } : {}),
        ...(fadeInVal !== undefined ? { fadeIn: resolveSeconds(fadeInVal, fps, 0) } : {}),
        ...(fadeOutVal !== undefined ? { fadeOut: resolveSeconds(fadeOutVal, fps, 0) } : {}),
      });
    }
    default: {
      const lowerChild = (childNode: AirNode): VisualClip | null => {
        const res = lowerNode(childNode, fps, compSize, [], 1, compileOptions, compTotalDuration);
        return res && !isAudioClip(res) ? res : null;
      };
      const advanced = lowerAdvancedLeaf(node, common, { start, duration }, compileOptions, fps, compTotalDuration, lowerChild);
      if (advanced) return advanced;
      throw createError(ErrorCode.CC1305, { pointer: "/", reason: `unsupported AIR node type "${(node as { type: string }).type}"` });
    }
  }
}

function lowerNode(
  node: AirNode,
  fps: number,
  compSize: { width: number; height: number },
  hoistedAudio: (AudioClip | SoundClip | TtsClip)[],
  depth = 0,
  compileOptions?: AirCompileOptions,
  compTotalDuration?: number,
): Clip | null {
  if (depth > 32) {
    throw createError(ErrorCode.CC1305, { pointer: "/", reason: "container nesting exceeds maximum depth of 32" });
  }
  if (node.type === "transition") {
    throw createError(ErrorCode.CC1305, { pointer: "/", reason: "unlowered transition node" });
  }
  if (!("children" in node)) {
    if (node.type === "component") {
      const duration = resolveSeconds(node.for ?? node.duration, fps, 5);
      const common = buildCommonProps(node, fps, duration, compileOptions);
      const lowerViewEntry = (rawEntry: unknown): VisualClip | null => {
        const built = typeof rawEntry === "function" ? (rawEntry as (p: Record<string, unknown>) => unknown)(node.props ?? {}) : rawEntry;
        const normalizeOne = (item: unknown): VisualClip | null => {
          if (!item || typeof item !== "object") return null;
          if ("tracks" in item && Array.isArray((item as Timeline).tracks)) {
            const items: VisualClip[] = [];
            for (const tr of (item as Timeline).tracks) {
              for (const c of tr.clips) {
                const lowered = "ir" in c || !("start" in c) ? lowerNode(c as AirNode, fps, compSize, hoistedAudio, depth + 1, compileOptions, duration) : c;
                if (lowered && !isAudioClip(lowered)) items.push(lowered);
              }
            }
            return items.length === 1 ? items[0]! : group(items, { start: 0, duration });
          }
          const isAirLike = !("start" in item) || "at" in item || "for" in item;
          const res = isAirLike
            ? lowerNode(item as AirNode, fps, compSize, hoistedAudio, depth + 1, compileOptions, duration)
            : (item as Clip);
          return res && !isAudioClip(res) ? res : null;
        };
        if (Array.isArray(built)) {
          const children = built.map(normalizeOne).filter((v): v is VisualClip => v !== null);
          return group(children, { start: 0, duration });
        }
        return normalizeOne(built);
      };

      const rawAngleKfs = node.keyframes && Array.isArray((node.keyframes as Record<string, unknown>).angle)
        ? ((node.keyframes as Record<string, ReadonlyArray<{ readonly at: number | string; readonly value: unknown }>>).angle)
        : undefined;
      if (rawAngleKfs && rawAngleKfs.length > 0 && node.views) {
        const viewKeys = Object.keys(node.views);
        const cues = rawAngleKfs.map((kf) => {
          const atSec = resolveSeconds(kf.at, fps, 0);
          const resolved = resolveAngleViewKey(viewKeys, String(kf.value ?? "front"));
          const baseVisual = resolved.key ? lowerViewEntry(node.views![resolved.key]) : null;
          const clipItem = baseVisual
            ? (resolved.autoMirror || node.mirrorX
                ? group([baseVisual], { start: 0, duration, transform: { scaleX: -1 } })
                : baseVisual)
            : group([], { start: 0, duration });
          return { atFrame: Math.max(0, Math.round(atSec * fps)), item: clipItem };
        });
        const restKfs = Object.fromEntries(Object.entries(node.keyframes ?? {}).filter(([k]) => k !== "angle"));
        return celClip({
          ...common,
          ...(Object.keys(restKfs).length > 0 ? { keyframes: common.keyframes } : {}),
          cues: cues as never,
          playMode: "once",
        });
      }

      const loweredViews = node.views
        ? Object.fromEntries(
            Object.entries(node.views)
              .map(([k, v]) => [k, lowerViewEntry(v)])
              .filter(([, v]) => v !== null),
          )
        : undefined;
      const expanded = expandComponentClip(
        {
          ...common,
          type: "component",
          ref: node.ref,
          ...(node.angle ? { angle: node.angle } : {}),
          ...(node.mirrorX !== undefined ? { mirrorX: node.mirrorX } : {}),
          ...(loweredViews ? { views: loweredViews as ComponentClip["views"] } : {}),
          ...(node.props ? { props: node.props } : {}),
          ...(node.timeline ? { timeline: node.timeline as Timeline } : {}),
        } as ComponentClip,
        0,
        {
          registry: compileOptions?.componentRegistry,
          fps,
          totalDuration: compTotalDuration,
        },
      );
      if (!expanded) {
        throw createError(ErrorCode.CC3007, {
          kind: "component",
          id: node.ref,
          available: listComponentDefs(compileOptions?.componentRegistry).join(", ") || "none",
        });
      }
      for (const a of expanded.audio) {
        if (isAudioClip(a)) hoistedAudio.push(a);
      }
      return expanded.group;
    }
    return lowerLeaf(node, fps, compSize, compileOptions, compTotalDuration);
  }
  const duration = resolveSeconds(node.for ?? node.duration, fps, 5);
  const common = buildCommonProps(node, fps, duration, compileOptions);
  const visuals: VisualClip[] = [];
  const localAudio: (AudioClip | SoundClip | TtsClip)[] = [];
  for (const child of node.children) {
    if (child.type === "transition") continue;
    const lowered = lowerNode(child, fps, compSize, localAudio, depth + 1, compileOptions, compTotalDuration);
    if (!lowered) continue;
    if (isAudioClip(lowered)) {
      localAudio.push(lowered);
    } else {
      visuals.push(lowered);
    }
  }
  for (const audioClip of localAudio) {
    hoistedAudio.push({ ...audioClip, start: common.start + (typeof audioClip.start === "number" ? audioClip.start : 0) });
  }
  if (visuals.length === 0) return null;
  return group(visuals, {
    ...common,
    ...(node.compositing !== undefined ? { compositing: node.compositing } : {}),
    ...(node.skeleton !== undefined ? { skeleton: node.skeleton } : {}),
    ...(node.pose !== undefined ? { pose: node.pose } : {}),
  });
}

export function lowerAir(air: AirDocument, compileOptions?: AirCompileOptions): Composition {
  const size = resolveSizePreset(air.size, { requireEven: true });
  const compTotalDuration = air.duration !== undefined ? resolveSeconds(air.duration, air.fps, 5) : undefined;
  const tracks: AnyTrack[] = [];
  for (const tr of air.tracks) {
    if (tr.kind === "folder") {
      tracks.push(...lowerAirTrackList(tr, [], [], (id, c, opts) => track(id, c, opts)));
      continue;
    }
    const visualClips: VisualClip[] = [];
    const audioClips: (AudioClip | SoundClip | TtsClip)[] = [];
    for (const node of tr.clips) {
      const lowered = lowerNode(node, air.fps, size, audioClips, 0, compileOptions, compTotalDuration);
      if (!lowered) continue;
      if (isAudioClip(lowered)) audioClips.push(lowered);
      else visualClips.push(lowered);
    }
    tracks.push(...lowerAirTrackList(tr, visualClips, audioClips, (id, c, opts) => track(id, c, opts)));
  }

  const sidechains = planAudioSidechains(air);
  const audioOpt = air.audio || sidechains.length > 0
    ? {
        ...(air.audio ?? {}),
        ...(sidechains.length > 0 ? { sidechains } : {}),
      }
    : undefined;

  const markers = lowerAirMarkers(air.markers, air.fps);

  const comp = composition({
    name: air.name,
    width: size.width,
    height: size.height,
    fps: air.fps,
    ...(air.duration !== undefined ? { duration: compTotalDuration } : {}),
    ...(air.background ? { background: air.background } : {}),
    ...(markers && markers.length > 0 ? { markers } : {}),
    ...(air.workArea ? { workArea: air.workArea } : {}),
    ...(audioOpt ? { audio: audioOpt as Composition["audio"] } : {}),
    ...(air.outputs && air.outputs.length > 0 ? { outputs: air.outputs as Composition["outputs"] } : {}),
    rootTimeline: timeline(tracks),
  });

  assertValidLoweredComposition(comp, compileOptions);
  return comp;
}

export function compileAir(air: AirDocument, options?: AirCompileOptions): Composition {
  return lowerAir(runAirPasses(air), options);
}
