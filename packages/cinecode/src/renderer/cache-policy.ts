import { createHash } from "node:crypto";
import type { AnyTrack, CelClip, GroupClip, SceneClip, VisualClip } from "../core/types/index.js";
import { serializeStable } from "../core/clips/serialize.js";
import { quantizeFrame, quantizeOpts } from "../core/time-quantize.js";
import { computeClipSpan } from "../core/validation/timeline.js";
import { resolveCelSequenceItem } from "./cel-sequence.js";
import { isEffectActive } from "./clip-effects.js";
import type { RenderContext } from "./engine-types.js";
import { resolveTrackEffectiveFrame } from "./rig-hierarchy.js";

const NON_STATIC_CLIP_TYPES = new Set([
  "video",
  "noise",
  "camera2d",
  "particle",
  "audioVisualizer",
  "model3d",
  "multiCamera",
  "subtitle",
  "meshwarp",
  "text3d",
]);

export const STATIC_SAFE_EFFECTS = new Set([
  "box-blur",
  "gaussian-blur",
  "neon-glow",
  "bloom",
  "vignette",
  "color-grading",
  "sharpen",
  "denoise",
  "chromatic-aberration",
  "depth-of-field",
  "lut",
  "rgb-curves",
  "chroma-key",
  "radial-blur",
  "directional-blur",
  "invert",
  "threshold",
  "posterize",
  "outline",
  "film-border",
]);

export function hasKeyframes(keyframes: unknown): boolean {
  if (!keyframes) return false;
  return Array.isArray(keyframes) ? keyframes.length > 0 : Object.keys(keyframes as object).length > 0;
}

export function isTemporallyQuantizedClip(clip: VisualClip): boolean {
  return (
    clip.timeStep !== undefined ||
    clip.holdFrames !== undefined ||
    clip.timeScale !== undefined ||
    clip.loop !== undefined
  );
}

/** Computes quantized local frame for held/quantized/procedural/cel clips. */
export function quantizedFrame(
  clip: VisualClip,
  context: RenderContext,
  track?: AnyTrack,
): number {
  const span = computeClipSpan(clip, context.conversion);
  const trackFrame = track ? (resolveTrackEffectiveFrame(context.frame, track, context.conversion) ?? context.frame) : context.frame;
  const rawLocal = trackFrame - span.startFrames;
  const clipDurationFrames = Math.max(1, span.endFrames - span.startFrames);
  return (
    quantizeFrame(rawLocal, {
      ...quantizeOpts(clip),
      ...(clip.loop ? { durationFrames: clipDurationFrames } : {}),
    }) ?? rawLocal
  );
}

function resolveCanvasFnHash(clip: VisualClip): string | undefined {
  const draw = (clip as { draw?: unknown }).draw;
  if (typeof draw !== "function") return undefined;
  return createHash("sha1").update(Function.prototype.toString.call(draw)).digest("hex").slice(0, 16);
}

/** Computes content/frame sub-key when a clip is procedural (`canvas`), `cel`, or temporally held. */
export function buildTemporalSubKey(
  clip: VisualClip,
  context: RenderContext,
  track?: AnyTrack,
): Record<string, unknown> | undefined {
  const quantizedLocalFrame = quantizedFrame(clip, context, track);
  if (clip.type === "canvas") {
    return {
      quantizedLocalFrame,
      ...(typeof (clip as { module?: unknown }).module === "string" ? { module: (clip as { module: string }).module } : {}),
      ...(resolveCanvasFnHash(clip) ? { drawHash: resolveCanvasFnHash(clip) } : {}),
    };
  }
  if (clip.type === "cel") {
    const cel = clip as CelClip;
    const item = resolveCelSequenceItem(cel, quantizedLocalFrame);
    return {
      celItem: item ? JSON.parse(serializeStable(item)) : null,
      ...(isTemporallyQuantizedClip(clip) ? { quantizedLocalFrame } : {}),
    };
  }
  if (clip.type === "group") {
    const childKeys = (clip as GroupClip).children
      .filter((c) => c.type !== "audio" && c.type !== "sound" && c.type !== "tts")
      .map((c) => buildTemporalSubKey(c as VisualClip, context, track))
      .filter(Boolean);
    if (isTemporallyQuantizedClip(clip) || childKeys.length > 0) {
      return {
        ...(isTemporallyQuantizedClip(clip) ? { quantizedLocalFrame } : {}),
        ...(childKeys.length > 0 ? { childKeys } : {}),
      };
    }
  }
  if (clip.type === "scene" && (clip as SceneClip).timeline) {
    const childKeys: unknown[] = [];
    for (const tr of (clip as SceneClip).timeline!.tracks) {
      if (tr.kind === "audio" || tr.kind === "subtitle" || tr.kind === "folder") continue;
      for (const c of tr.clips) {
        const sub = buildTemporalSubKey(c as VisualClip, context, track);
        if (sub) childKeys.push(sub);
      }
    }
    if (isTemporallyQuantizedClip(clip) || childKeys.length > 0) {
      return {
        ...(isTemporallyQuantizedClip(clip) ? { quantizedLocalFrame } : {}),
        ...(childKeys.length > 0 ? { childKeys } : {}),
      };
    }
  }
  if (isTemporallyQuantizedClip(clip) || (track && resolveTrackEffectiveFrame(context.frame, track, context.conversion) !== context.frame)) {
    return { quantizedLocalFrame };
  }
  return undefined;
}

/** Recursively verifies whether a clip (or static/held subtree) can reuse cached surfaces safely. */
export function isClipTreeStaticSafe(
  clip: VisualClip,
  context: RenderContext,
  allowQuantizedKeyframes = false,
  depth = 0,
): boolean {
  if (depth > 8) return false;
  if (NON_STATIC_CLIP_TYPES.has(clip.type)) return false;
  if (clip.transitionIn || clip.transitionOut) return false;
  if (clip.matte !== undefined) return false;
  if ((clip as { timeRemap?: unknown }).timeRemap !== undefined) return false;
  if ((clip as { morphKeyframes?: unknown }).morphKeyframes !== undefined) return false;
  if (clip.parentId !== undefined || clip.muted === true) return false;
  const quantized = isTemporallyQuantizedClip(clip);
  const forcedStatic = (clip as { staticCache?: boolean; cacheStrategy?: string }).staticCache === true ||
    (clip as { cacheStrategy?: string }).cacheStrategy === "static-part";
  if (clip.keyframes && Object.keys(clip.keyframes).length > 0 && !allowQuantizedKeyframes && !quantized) {
    return false;
  }
  if (clip.type === "canvas" && !quantized) {
    return false;
  }
  if (forcedStatic && !hasKeyframes(clip.keyframes) && (!clip.effects || clip.effects.length === 0) && clip.type !== "group" && clip.type !== "scene") {
    return true;
  }

  if (clip.type === "text") {
    const textClip = clip as VisualClip & {
      characterAccess?: boolean;
      wordAccess?: boolean;
      lineAccess?: boolean;
    };
    if (textClip.characterAccess || textClip.wordAccess || textClip.lineAccess) {
      return false;
    }
  }

  if (clip.type === "group") {
    const children = (clip as GroupClip).children;
    if (!children.every((c) => c.type === "audio" || c.type === "sound" || c.type === "tts" || isClipTreeStaticSafe(c as VisualClip, context, quantized || allowQuantizedKeyframes, depth + 1))) {
      return false;
    }
  } else if (clip.type === "scene") {
    const timeline = (clip as SceneClip).timeline;
    if (!timeline) return false;
    for (const tr of timeline.tracks) {
      if (tr.kind === "audio" || tr.kind === "subtitle" || tr.kind === "folder") continue;
      if (!tr.clips.every((c) => isClipTreeStaticSafe(c as VisualClip, context, quantized || allowQuantizedKeyframes, depth + 1))) {
        return false;
      }
    }
  } else if (clip.type === "cel") {
    const span = computeClipSpan(clip, context.conversion);
    const qFrame = quantizedFrame(clip, context);
    if (qFrame < 0 && span.startFrames > context.frame) return false;
  }

  if (clip.effects && clip.effects.length > 0) {
    for (const effect of clip.effects) {
      if (!isEffectActive(effect, context)) continue;
      if (hasKeyframes(effect.keyframes)) return false;
      if (!STATIC_SAFE_EFFECTS.has(effect.name)) return false;
      if (effect.name === "film-border" && effect.params?.mode === "vhs") return false;
    }
  }

  return true;
}
