import type { SKRSContext2D } from "@napi-rs/canvas";
import type { Clip, VisualClip } from "../core/types/index.js";
import { computeClipSpan } from "../core/validation/timeline.js";
import { resolveClipKeyframes } from "../core/keyframes/engine.js";
import { createError, ErrorCode } from "../errors/index.js";
import { createCanvas, createContext, clearCanvas, type Mask, type Matte } from "./composite/engine.js";
import type { RenderContext } from "./engine-types.js";
import { applyEffects } from "./clip-effects.js";
import { getMask } from "./shapes-render.js";
import { loadCachedImage } from "./video-cache.js";

export type DrawClipMode = "direct" | "layer";

export type DrawClipFn = (
  ctx: SKRSContext2D,
  clip: VisualClip,
  context: RenderContext,
  seed: number,
  drawMode?: DrawClipMode,
) => Promise<void>;

function findNamedClip(
  context: RenderContext,
  sourceName: string,
): { readonly clip: VisualClip; readonly active: boolean } | null {
  for (const track of context.composition.rootTimeline.tracks) {
    if (track.kind === "audio" || track.kind === "subtitle" || track.kind === "folder" || track.muted === true) continue;
    for (const raw of track.clips) {
      const candidate = raw as VisualClip & { id?: string };
      if (candidate.name !== sourceName && candidate.id !== sourceName) continue;
      const span = computeClipSpan(raw as Clip, context.conversion);
      const isActive = span.startFrames <= context.frame && context.frame < span.endFrames;
      return { clip: candidate, active: isActive };
    }
  }
  return null;
}

/** Resolves a clip's alpha or luminance matte to a rasterized Canvas at composition dimensions. */
export async function resolveClipMatte(
  clip: VisualClip,
  context: RenderContext,
  seed: number,
  drawClipFn: DrawClipFn,
  visited = new Set<string>(),
): Promise<Matte | undefined> {
  if (!clip.matte) return undefined;
  const { source, kind } = clip.matte;
  const width = Math.max(1, Math.round(context.width));
  const height = Math.max(1, Math.round(context.height));

  if (visited.has(source)) {
    throw createError(ErrorCode.CC3005, {
      context: `matte resolution (${source})`,
      function: "recursive matte reference",
    });
  }

  const named = findNamedClip(context, source);
  const matteCanvas = createCanvas(width, height);
  const matteCtx = createContext(matteCanvas);
  clearCanvas(matteCtx, width, height);

  if (named) {
    if (!named.active) {
      return { kind, source: matteCanvas };
    }
    const nextVisited = new Set(visited);
    nextVisited.add(source);
    const activeMatteClip = resolveClipKeyframes(named.clip, context.frame, context.composition.fps);
    await drawClipFn(matteCtx, activeMatteClip, context, seed);
    const effected = applyEffects(matteCanvas, activeMatteClip, context);
    return { kind, source: effected };
  }

  try {
    const img = await loadCachedImage(source, context.session);
    matteCtx.drawImage(img, 0, 0, width, height);
    return { kind, source: matteCanvas };
  } catch (error) {
    throw createError(
      ErrorCode.CC2001,
      { path: source },
      {
        cause: error,
        fixHint: "Ensure matte.source references a named clip in the composition or an existing image file.",
      },
    );
  }
}

export async function resolveMaskAndMatte(
  clip: VisualClip,
  context: RenderContext,
  seed: number,
  width: number,
  height: number,
  drawClipFn: DrawClipFn,
): Promise<{ readonly mask: Mask | undefined; readonly matte: Matte | undefined }> {
  return {
    mask: getMask(clip, width, height),
    matte: await resolveClipMatte(clip, context, seed, drawClipFn),
  };
}
