import { adjustment, audio, composition, group, image, shape, solid, text, timeline, track, video } from "../core/index.js";
import { parseDurationInput } from "../core/time-input.js";
import type { AnyTrack, AudioClip, Clip, Composition, EffectRef, SoundClip, TransitionRef, TtsClip, VisualClip } from "../core/types/index.js";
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

function lowerLeaf(node: AirLeafNode, fps: number, compSize: { width: number; height: number }): Clip {
  const start = resolveSeconds(node.at ?? node.start, fps, 0);
  const duration = resolveSeconds(node.for ?? node.duration, fps, 5);
  const transitionIn = lowerTransitionRef(node.transitionIn, fps);
  const transitionOut = lowerTransitionRef(node.transitionOut, fps);
  const common = {
    start,
    duration,
    ...(node.opacity !== undefined ? { opacity: node.opacity } : {}),
    ...(node.position ? { x: Number(node.position.x), y: Number(node.position.y) } : {}),
    ...(node.scale !== undefined ? { scale: node.scale } : {}),
    ...(node.rotation !== undefined ? { rotation: node.rotation } : {}),
    ...(node.blend !== undefined ? { blend: node.blend } : {}),
    ...(node.mask !== undefined ? { mask: node.mask } : {}),
    ...(node.matte !== undefined ? { matte: node.matte } : {}),
    ...(node.effects !== undefined ? { effects: node.effects as readonly EffectRef[] } : {}),
    ...(transitionIn ? { transitionIn } : {}),
    ...(transitionOut ? { transitionOut } : {}),
  };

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
): Clip | null {
  if (node.type === "transition") {
    throw createError(ErrorCode.CC1305, { pointer: "/", reason: "unlowered transition node" });
  }
  if (!("children" in node)) {
    return lowerLeaf(node, fps, compSize);
  }
  const start = resolveSeconds(node.at ?? node.start, fps, 0);
  const duration = resolveSeconds(node.for ?? node.duration, fps, 5);
  const transitionIn = lowerTransitionRef(node.transitionIn, fps);
  const transitionOut = lowerTransitionRef(node.transitionOut, fps);
  const visuals: VisualClip[] = [];
  for (const child of node.children) {
    if (child.type === "transition") continue;
    const lowered = lowerLeaf(child, fps, compSize);
    if (isAudioClip(lowered)) {
      hoistedAudio.push({ ...lowered, start: start + (typeof lowered.start === "number" ? lowered.start : 0) });
    } else {
      visuals.push(lowered);
    }
  }
  if (visuals.length === 0) return null;
  return group(visuals, {
    start,
    duration,
    ...(node.opacity !== undefined ? { opacity: node.opacity } : {}),
    ...(node.position ? { x: Number(node.position.x), y: Number(node.position.y) } : {}),
    ...(transitionIn ? { transitionIn } : {}),
    ...(transitionOut ? { transitionOut } : {}),
  });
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
