import { adjustment, audio, composition, group, image, shape, solid, text, timeline, track, video } from "../core/index.js";
import { parseDurationInput } from "../core/time-input.js";
import type { AnyTrack, AudioClip, Clip, ComponentClip, Composition, EffectRef, SoundClip, Timeline, TransitionRef, TtsClip, VisualClip } from "../core/types/index.js";
import { expandComponentClip, listComponentDefs } from "../core/define/component-expand.js";
import { validateComposition } from "../core/validation/index.js";
import { resolveSizePreset } from "../core/units.js";
import { createError, ErrorCode } from "../errors/index.js";
import { resolveLayoutPass, resolveUnitsPass } from "./layout-passes.js";
import { planAudioSidechains, resolveAudioPass } from "./passes/audio.js";
import { resolveEditsPass } from "./passes/edits.js";
import { resolveTimePass } from "./passes/time.js";
import { resolveTransitionsPass } from "./passes/transitions.js";
import type { AirDocument, AirLeafNode, AirNode, AirTimeValue } from "./schema.js";
import { lowerAdvancedLeaf } from "./lower-advanced.js";
import { lowerMotionAndKeyframes } from "./lower-motion.js";

export type AirCompilerPass = (air: AirDocument) => AirDocument;

export const resolveAssets: AirCompilerPass = (air) => air;

export const resolveEdits: AirCompilerPass = (air) => resolveEditsPass(air);

export const resolveUnits: AirCompilerPass = (air) => resolveUnitsPass(air);

export const resolveLayout: AirCompilerPass = (air) => resolveLayoutPass(air);

export const resolveTime: AirCompilerPass = (air) => resolveTimePass(air);

export const resolveTransitions: AirCompilerPass = (air) => resolveTransitionsPass(air);

export const resolveAudio: AirCompilerPass = (air) => resolveAudioPass(air);

export const AIR_PASS_PIPELINE: readonly AirCompilerPass[] = [
  resolveAssets,
  resolveEdits,
  resolveUnits,
  resolveLayout,
  resolveTime,
  resolveTransitions,
  resolveAudio,
];

function resolveSeconds(val: AirTimeValue | undefined, fps: number, fallback: number): number {
  if (val === undefined) return fallback;
  if (typeof val === "number") return val;
  const parsed = parseDurationInput(val, fps);
  if (!parsed.ok) {
    throw createError(ErrorCode.CC1305, { pointer: "/", reason: `invalid duration "${val}"` });
  }
  return parsed.seconds;
}

function lowerTransitionRef(
  marker: { readonly name: string; readonly duration: AirTimeValue; readonly params?: Record<string, unknown> } | undefined,
  fps: number,
): TransitionRef | undefined {
  if (!marker) return undefined;
  return {
    name: marker.name,
    duration: resolveSeconds(marker.duration, fps, 1),
    ...(marker.params ? { params: marker.params as TransitionRef["params"] } : {}),
  };
}

function buildCommonProps(
  node: Exclude<AirNode, { type: "transition" }>,
  fps: number,
  duration: number,
) {
  const start = resolveSeconds(node.at ?? node.start, fps, 0);
  const rawIn = lowerTransitionRef(node.transitionIn, fps);
  const rawOut = lowerTransitionRef(node.transitionOut, fps);
  const baseVisual = {
    ...(node.opacity !== undefined ? { opacity: node.opacity } : {}),
    ...(node.position ? { x: Number(node.position.x), y: Number(node.position.y) } : {}),
    ...(node.scale !== undefined ? { scale: node.scale } : {}),
    ...(node.rotation !== undefined ? { rotation: node.rotation } : {}),
  };
  const motion = lowerMotionAndKeyframes({
    rawKeyframes: node.keyframes,
    transitionIn: rawIn,
    transitionOut: rawOut,
    baseVisual,
    duration,
    fps,
  });
  return {
    start,
    duration,
    ...baseVisual,
    ...(node.blend !== undefined ? { blend: node.blend } : {}),
    ...(node.mask !== undefined ? { mask: node.mask } : {}),
    ...(node.matte !== undefined ? { matte: node.matte } : {}),
    ...(node.effects !== undefined ? { effects: node.effects as readonly EffectRef[] } : {}),
    ...(node.motionBlur !== undefined ? { motionBlur: node.motionBlur } : {}),
    ...(motion.keyframes ? { keyframes: motion.keyframes } : {}),
    ...(motion.transitionIn ? { transitionIn: motion.transitionIn } : {}),
    ...(motion.transitionOut ? { transitionOut: motion.transitionOut } : {}),
  };
}

function lowerLeaf(node: AirLeafNode, fps: number, compSize: { width: number; height: number }): Clip {
  const duration = resolveSeconds(node.for ?? node.duration, fps, 5);
  const common = buildCommonProps(node, fps, duration);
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
      });
    case "adjustment":
      return adjustment({
        ...common,
        ...(typeof node.width === "number" ? { width: node.width } : {}),
        ...(typeof node.height === "number" ? { height: node.height } : {}),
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
        ...(node.loop !== undefined ? { loop: node.loop } : {}),
        ...(node.speed !== undefined ? { speed: node.speed } : {}),
        ...(trimStartVal !== undefined ? { trimStart: resolveSeconds(trimStartVal, fps, 0) } : {}),
        ...(trimEndVal !== undefined ? { trimEnd: resolveSeconds(trimEndVal, fps, 0) } : {}),
        ...(fadeInVal !== undefined ? { fadeIn: resolveSeconds(fadeInVal, fps, 0) } : {}),
        ...(fadeOutVal !== undefined ? { fadeOut: resolveSeconds(fadeOutVal, fps, 0) } : {}),
      });
    }
    default: {
      const advanced = lowerAdvancedLeaf(node, common, { start, duration });
      if (advanced) return advanced;
      throw createError(ErrorCode.CC1305, { pointer: "/", reason: `unsupported AIR node type "${(node as { type: string }).type}"` });
    }
  }
}

function isAudioClip(clip: Clip): clip is AudioClip | SoundClip | TtsClip {
  return clip.type === "audio" || clip.type === "sound" || clip.type === "tts";
}

function lowerNode(
  node: AirNode,
  fps: number,
  compSize: { width: number; height: number },
  hoistedAudio: (AudioClip | SoundClip | TtsClip)[],
  depth = 0,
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
      const common = buildCommonProps(node, fps, duration);
      const expanded = expandComponentClip({
        ...common,
        type: "component",
        ref: node.ref,
        ...(node.props ? { props: node.props } : {}),
        ...(node.timeline ? { timeline: node.timeline as Timeline } : {}),
      } as ComponentClip);
      if (!expanded) {
        throw createError(ErrorCode.CC3007, {
          kind: "component",
          id: node.ref,
          available: listComponentDefs().join(", ") || "none",
        });
      }
      for (const a of expanded.audio) {
        if (isAudioClip(a)) hoistedAudio.push(a);
      }
      return expanded.group;
    }
    return lowerLeaf(node, fps, compSize);
  }
  const duration = resolveSeconds(node.for ?? node.duration, fps, 5);
  const common = buildCommonProps(node, fps, duration);
  const visuals: VisualClip[] = [];
  const localAudio: (AudioClip | SoundClip | TtsClip)[] = [];
  for (const child of node.children) {
    if (child.type === "transition") continue;
    const lowered = lowerNode(child, fps, compSize, localAudio, depth + 1);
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
  return group(visuals, common);
}

export function lowerAir(air: AirDocument): Composition {
  const size = resolveSizePreset(air.size, { requireEven: true });
  const tracks: AnyTrack[] = [];
  for (const tr of air.tracks) {
    const visualClips: VisualClip[] = [];
    const audioClips: (AudioClip | SoundClip | TtsClip)[] = [];
    for (const node of tr.clips) {
      const lowered = lowerNode(node, air.fps, size, audioClips);
      if (!lowered) continue;
      if (isAudioClip(lowered)) {
        audioClips.push(lowered);
      } else {
        visualClips.push(lowered);
      }
    }
    if (tr.kind === "audio") {
      tracks.push({ id: tr.id, name: tr.id, kind: "audio", clips: audioClips } as AnyTrack);
      continue;
    }
    if (visualClips.length > 0 || audioClips.length === 0) {
      tracks.push(track(tr.id, visualClips, {
        ...(tr.opacity !== undefined ? { opacity: tr.opacity } : {}),
      }));
    }
    if (audioClips.length > 0) {
      const audioId = visualClips.length > 0 ? `${tr.id}-audio` : tr.id;
      tracks.push({
        id: audioId,
        name: audioId,
        kind: "audio",
        clips: audioClips,
      } as AnyTrack);
    }
  }

  const sidechains = planAudioSidechains(air);
  const audioOpt = air.audio || sidechains.length > 0
    ? {
        ...(air.audio ?? {}),
        ...(sidechains.length > 0 ? { sidechains } : {}),
      }
    : undefined;

  const comp = composition({
    name: air.name,
    width: size.width,
    height: size.height,
    fps: air.fps,
    ...(air.duration !== undefined ? { duration: resolveSeconds(air.duration, air.fps, 5) } : {}),
    ...(air.background ? { background: air.background } : {}),
    ...(audioOpt ? { audio: audioOpt as Composition["audio"] } : {}),
    ...(air.outputs && air.outputs.length > 0 ? { outputs: air.outputs as Composition["outputs"] } : {}),
    rootTimeline: timeline(tracks),
  });

  const validation = validateComposition(comp);
  if (!validation.valid) {
    const msg = validation.errors[0]?.message ?? "invalid lowered composition";
    throw createError(ErrorCode.CC1305, { pointer: "/", reason: msg });
  }
  return comp;
}

export function compileAir(air: AirDocument): Composition {
  let current = air;
  for (const pass of AIR_PASS_PIPELINE) {
    current = pass(current);
  }
  return lowerAir(current);
}
