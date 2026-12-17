import type { Clip, Composition, VisualClip } from "../core/types/index.js";
import { computeClipSpan } from "../core/validation/timeline.js";
import { canPassthroughGroup } from "./clip-containers.js";
import { isEffectActive, transitionFrames } from "./clip-effects.js";
import type { RenderContext } from "./engine-types.js";
import { hasDirectGroupAlphaParity } from "./rig-hierarchy.js";
import { activeRuntime } from "./runtime.js";
import { getMask, getMatte, resolveBlendMode } from "./shapes-render.js";
import { clipUsesPlane3d } from "./plane3d.js";

type Track = Composition["rootTimeline"]["tracks"][number];

export type DrawMode = "direct" | "layer";

export type DrawPlanReason =
  | "direct"
  | "legacy-planner"
  | "blend-mode"
  | "effects"
  | "mask"
  | "matte"
  | "transition"
  | "composite-type"
  | "opacity-with-dropShadow"
  | "opacity-multipart"
  | "opacity-complex-clip"
  | "underlying-needed"
  | "motion-blur";

export interface ClipDrawClassification {
  readonly mode: DrawMode;
  readonly reason: DrawPlanReason;
}

export function getActiveTransitionState(
  clip: VisualClip,
  context: RenderContext,
): { readonly inEntry: boolean; readonly inExit: boolean } | "unknown" {
  const inRef = clip.transitionIn;
  const outRef = clip.transitionOut;
  if (!inRef && !outRef) return { inEntry: false, inExit: false };

  const runtime = context.runtime ?? activeRuntime();
  const inProcessor = inRef ? runtime.resolveTransition(inRef.name) : undefined;
  const outProcessor = outRef ? runtime.resolveTransition(outRef.name) : undefined;
  if ((inRef && !inProcessor) || (outRef && !outProcessor)) return "unknown";

  const span = computeClipSpan(clip, context.conversion);
  const durationFrames = Math.max(1, span.endFrames - span.startFrames);
  let entryFrames = inRef && inProcessor ? transitionFrames(inRef, inProcessor, context.conversion) : 0;
  let exitFrames = outRef && outProcessor ? transitionFrames(outRef, outProcessor, context.conversion) : 0;
  if (entryFrames + exitFrames > durationFrames) {
    const factor = durationFrames / (entryFrames + exitFrames);
    entryFrames *= factor;
    exitFrames *= factor;
  }

  const inEntry = entryFrames > 0 && context.frame < span.startFrames + entryFrames;
  const exitStart = span.endFrames - exitFrames;
  const inExit = exitFrames > 0 && context.frame >= exitStart;
  return { inEntry, inExit };
}

function isSinglePartClip(clip: VisualClip): { readonly ok: boolean; readonly reason: DrawPlanReason } {
  if (clip.dropShadow) {
    return { ok: false, reason: "opacity-with-dropShadow" };
  }
  switch (clip.type) {
    case "solid":
    case "image":
    case "video":
      return { ok: true, reason: "direct" };
    case "shape":
    case "text": {
      const styled = clip as { stroke?: unknown; shadow?: unknown };
      if (styled.stroke || styled.shadow) {
        return { ok: false, reason: "opacity-multipart" };
      }
      return { ok: true, reason: "direct" };
    }
    default:
      return { ok: false, reason: "opacity-complex-clip" };
  }
}

const DIRECT_CLIP_TYPES = new Set(["solid", "shape", "text", "image", "video"]);

export function classifyClipDraw(
  clip: VisualClip,
  track: Track | undefined,
  context: RenderContext,
): ClipDrawClassification {
  if (clipUsesPlane3d(clip)) {
    return { mode: "layer", reason: "composite-type" };
  }
  if (clip.type === "group") {
    const trackOpacity = typeof track?.opacity === "number" ? track.opacity : 1;
    const trackBlend = resolveBlendMode(track?.blendMode ?? track?.blend);
    const passthroughOk =
      canPassthroughGroup(clip as VisualClip & { readonly children: readonly Clip[] }, context) &&
      trackBlend === "source-over" &&
      (clip.opacity ?? 1) * trackOpacity >= 1 &&
      ((clip as { compositing?: string }).compositing === "passthrough" || hasDirectGroupAlphaParity(clip.children));
    return passthroughOk ? { mode: "direct", reason: "direct" } : { mode: "layer", reason: "composite-type" };
  }
  if (!DIRECT_CLIP_TYPES.has(clip.type)) {
    return { mode: "layer", reason: "composite-type" };
  }
  if (clip.dropShadow) {
    return { mode: "layer", reason: "opacity-with-dropShadow" };
  }
  if (clip.type === "text" && (clip as { shadow?: unknown }).shadow) {
    return { mode: "layer", reason: "opacity-multipart" };
  }
  if (resolveBlendMode(clip.blend ?? track?.blendMode ?? track?.blend) !== "source-over") {
    return { mode: "layer", reason: "blend-mode" };
  }
  if (clip.effects && clip.effects.some((effect) => isEffectActive(effect, context))) {
    return { mode: "layer", reason: "effects" };
  }
  if (getMask(clip, context.width, context.height) !== undefined) {
    return { mode: "layer", reason: "mask" };
  }
  if (getMatte(clip, context.width, context.height) !== undefined) {
    return { mode: "layer", reason: "matte" };
  }
  const transitionState = getActiveTransitionState(clip, context);
  if (transitionState === "unknown" || transitionState.inEntry || transitionState.inExit) {
    return { mode: "layer", reason: "transition" };
  }

  const trackOpacity = typeof track?.opacity === "number" ? track.opacity : 1;
  const effectiveOpacity = (clip.opacity ?? 1) * trackOpacity;
  if (effectiveOpacity < 1) {
    if ((clip.transform?.rotation ?? 0) !== 0) {
      return { mode: "layer", reason: "opacity-multipart" };
    }
    const singlePart = isSinglePartClip(clip);
    if (!singlePart.ok) {
      return { mode: "layer", reason: singlePart.reason };
    }
  }

  return { mode: "direct", reason: "direct" };
}

export function classifyDrawMode(clip: VisualClip, track: Track | undefined, context: RenderContext): DrawMode {
  return classifyClipDraw(clip, track, context).mode;
}
