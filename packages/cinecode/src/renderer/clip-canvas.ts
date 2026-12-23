import { isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { SKRSContext2D } from "@napi-rs/canvas";
import type { CanvasClip, CanvasDrawContext, Clip, ComponentClip, Composition } from "../core/types/index.js";
import type { ComponentRegistry } from "../core/define/component-registry.js";
import { expandComponentClip } from "../core/define/component-expand.js";
import { resolveClipKeyframes } from "../core/keyframes/index.js";
import { computeClipSpan } from "../core/validation/timeline.js";
import { createError, ErrorCode, isCinecodeError } from "../errors/index.js";
import { getActiveProjectRoot, getModuleVersion } from "../loader/ts-hook.js";
import type { RenderContext } from "./engine-types.js";
import { applyTransform, createDefaultTransform, type Rect, type ShapeDrawParams } from "./shapes/index.js";

type DrawCallable = (context: CanvasDrawContext) => void | Promise<void>;

const moduleDrawCache = new Map<string, DrawCallable>();

export function clearCanvasModuleCache(): void {
  moduleDrawCache.clear();
}

function resolveDrawModuleUrl(spec: string): string {
  const baseUrl = spec.startsWith("file://")
    ? new URL(spec)
    : pathToFileURL(isAbsolute(spec) ? spec : resolve(getActiveProjectRoot(), spec));
  const gen = getModuleVersion(baseUrl.href);
  if (gen > 0) baseUrl.searchParams.set("hmr", String(gen));
  return baseUrl.href;
}

async function resolveCanvasDrawFn(clip: CanvasClip): Promise<DrawCallable> {
  if (typeof clip.draw === "function") return clip.draw;
  if (!clip.module) {
    throw createError(ErrorCode.CC3007, {
      kind: "canvas clip",
      id: clip.id ?? clip.name ?? "canvas",
      available: "provide draw(ctx) callback or serializable { module, exportName }",
    });
  }
  const url = resolveDrawModuleUrl(clip.module);
  const cached = moduleDrawCache.get(url);
  if (cached) return cached;
  const mod = (await import(url)) as Record<string, unknown>;
  const target = clip.exportName ? mod[clip.exportName] : (mod.default ?? mod.draw);
  let fn: DrawCallable | undefined;
  if (typeof target === "function") {
    fn = target as DrawCallable;
  } else if (target && typeof target === "object" && typeof (target as { draw?: unknown }).draw === "function") {
    fn = (target as { draw: DrawCallable }).draw;
  }
  if (!fn) {
    throw createError(ErrorCode.CC3008, {
      path: clip.module,
      expected: `canvas draw function at export "${clip.exportName ?? "default"}"`,
    });
  }
  moduleDrawCache.set(url, fn);
  return fn;
}

/** Executes a first-class procedural `CanvasClip` onto the active 2D canvas context. */
export async function drawCanvasClip(
  ctx: SKRSContext2D,
  clip: CanvasClip,
  bounds: Rect,
  params: ShapeDrawParams,
  context: RenderContext,
  seed: number,
): Promise<void> {
  const clipLabel = clip.id ?? clip.name ?? "canvas";
  let drawFn: DrawCallable;
  try {
    drawFn = await resolveCanvasDrawFn(clip);
  } catch (err) {
    if (isCinecodeError(err)) throw err;
    throw createError(ErrorCode.CC3105, {
      clip: clipLabel,
      reason: err instanceof Error ? err.message : String(err),
    }, { cause: err, location: { clip: clipLabel } });
  }
  const span = computeClipSpan(clip as Clip, context.conversion);
  const totalFrames = Math.max(1, span.endFrames - span.startFrames);
  const rawProgress = (context.frame - span.startFrames) / totalFrames;
  const progress = Math.max(0, Math.min(1, rawProgress));
  const fpsNum = context.conversion.fpsRational.num;
  const fpsDen = context.conversion.fpsRational.den;
  const exactTime = (context.frame * fpsDen) / fpsNum;
  const resolvedParams = clip.keyframes
    ? resolveClipKeyframes(clip, context.frame, fpsNum / fpsDen).params
    : clip.params;

  ctx.save();
  try {
    if (params.transform) {
      applyTransform(ctx, { ...createDefaultTransform(), ...params.transform }, bounds.width, bounds.height);
    }
    if (params.opacity !== undefined && params.opacity < 1) {
      ctx.globalAlpha *= params.opacity;
    }
    await drawFn({
      ctx,
      width: bounds.width,
      height: bounds.height,
      frame: context.frame,
      frameIndex: Math.floor(context.frame),
      fps: context.conversion.fpsFloat,
      fpsNum,
      fpsDen,
      time: exactTime,
      progress,
      seed: clip.seed ?? seed,
      ...(resolvedParams ? { params: resolvedParams } : {}),
    });
  } catch (err) {
    if (isCinecodeError(err)) throw err;
    throw createError(ErrorCode.CC3105, {
      clip: clipLabel,
      reason: err instanceof Error ? err.message : String(err),
    }, { cause: err, location: { clip: clipLabel } });
  } finally {
    ctx.restore();
  }
}

function clipHasInlineCanvasDraw(clip: Clip, registry?: ComponentRegistry, fps?: number, totalDuration?: number | string): boolean {
  if (clip.type === "canvas") {
    return typeof clip.draw === "function" && !clip.module;
  }
  if (clip.type === "group") {
    return clip.children.some((child) => clipHasInlineCanvasDraw(child, registry, fps, totalDuration));
  }
  if (clip.type === "scene" && clip.timeline) {
    return clip.timeline.tracks.some((tr) => tr.clips.some((c) => clipHasInlineCanvasDraw(c as Clip, registry, fps, totalDuration)));
  }
  if (clip.type === "component") {
    const expanded = expandComponentClip(clip as ComponentClip, 0, { registry, fps, totalDuration });
    return expanded ? expanded.group.children.some((c) => clipHasInlineCanvasDraw(c, registry, fps, totalDuration)) : false;
  }
  return false;
}

/** Detects inline `canvas()` closures that cannot cross worker structured/JSON serialization without a `module`. */
export function hasNonSerializableCanvasHooks(composition: Composition, componentRegistry?: ComponentRegistry): boolean {
  return composition.rootTimeline.tracks.some((track) =>
    track.clips.some((clip) => clipHasInlineCanvasDraw(clip as Clip, componentRegistry, composition.fps, composition.duration)),
  );
}
