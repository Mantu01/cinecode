import { createError, ErrorCode } from "../../errors/index.js";
import { parseTimeInput } from "../time-input.js";
import { isAudioClip, type Clip, type ComponentClip, type GroupClip, type Timeline, type VisualClip } from "../types/index.js";
import { resolveAngleViewKey } from "./angles.js";
import { ComponentRegistry } from "./component-registry.js";
import type { ComponentDef } from "./definitions.js";

export { ComponentRegistry, componentSet } from "./component-registry.js";

export interface ExpandComponentOptions {
  readonly registry?: ComponentRegistry;
  readonly fps?: number;
  readonly totalDuration?: number | string;
}

export function registerComponentDef<P>(def: ComponentDef<P>, registry?: ComponentRegistry): void {
  if (registry) registry.register(def);
}

export function resolveComponentDef(
  ref: string,
  registry?: ComponentRegistry,
): ComponentDef<Record<string, unknown>> | undefined {
  return registry?.resolve(ref);
}

export function listComponentDefs(registry?: ComponentRegistry): readonly string[] {
  return registry?.list() ?? [];
}

function resolveTimeValue(
  val: number | string | undefined,
  fps: number,
  totalDuration?: number,
): number | undefined {
  if (typeof val === "number") return Number.isFinite(val) ? val : undefined;
  if (typeof val !== "string") return undefined;
  const trimmed = val.trim();
  if (!trimmed) return undefined;
  if (trimmed.endsWith("%") && totalDuration !== undefined && Number.isFinite(totalDuration)) {
    const pct = Number(trimmed.slice(0, -1));
    if (Number.isFinite(pct)) return (pct / 100) * totalDuration;
  }
  const parsed = parseTimeInput(trimmed, fps);
  return parsed.ok ? parsed.time.seconds : undefined;
}

function resolveOffsetSeconds(val: number | string | undefined, fps: number, totalDuration?: number): number {
  return resolveTimeValue(val, fps, totalDuration) ?? 0;
}

function inferTimelineDuration(timeline: Timeline, fps: number, fallback?: number): number | undefined {
  let maxEnd = 0;
  for (const track of timeline.tracks) {
    for (const raw of track.clips) {
      const c = raw as { start?: number | string; duration?: number | string; end?: number | string };
      const s = resolveTimeValue(c.start, fps, fallback) ?? 0;
      const e = c.end !== undefined ? resolveTimeValue(c.end, fps, fallback) : undefined;
      const d = c.duration !== undefined ? resolveTimeValue(c.duration, fps, fallback) : undefined;
      const end = e ?? (d !== undefined ? s + d : s);
      if (end > maxEnd) maxEnd = end;
    }
  }
  return maxEnd > 0 ? maxEnd : fallback;
}

function normalizeChildTiming<T extends Clip>(
  clip: T,
  fps: number,
  parentDuration: number | undefined,
): T {
  const c = clip as unknown as Record<string, unknown>;
  const resolvedStart = resolveTimeValue(c.start as number | string | undefined, fps, parentDuration);
  const resolvedDuration = resolveTimeValue(c.duration as number | string | undefined, fps, parentDuration);
  const resolvedEnd = resolveTimeValue(c.end as number | string | undefined, fps, parentDuration);
  if (
    resolvedStart === undefined &&
    resolvedDuration === undefined &&
    resolvedEnd === undefined
  ) {
    return clip;
  }
  return {
    ...c,
    ...(resolvedStart !== undefined ? { start: resolvedStart } : {}),
    ...(resolvedDuration !== undefined ? { duration: resolvedDuration } : {}),
    ...(resolvedEnd !== undefined ? { end: resolvedEnd } : {}),
  } as unknown as T;
}

export interface ExpandedComponent {
  readonly group: GroupClip;
  readonly audio: readonly Clip[];
}

/**
 * Expands a `ComponentClip` (from embedded `timeline` or a scoped `ComponentRegistry`) into a
 * `GroupClip` plus hoisted audio clips. Returns `null` when unresolved.
 */
function unwrapViewEntry(raw: unknown): Clip | Timeline | readonly Clip[] {
  if (raw && typeof raw === "object" && "node" in raw && "for" in raw) {
    return (raw as { node: Clip }).node;
  }
  return raw as Clip | Timeline | readonly Clip[];
}

function timelineFromViewEntry(entry: unknown, label: string): Timeline {
  const val = unwrapViewEntry(entry);
  if (val && typeof val === "object" && "tracks" in val && Array.isArray((val as Timeline).tracks)) {
    return val as Timeline;
  }
  if (Array.isArray(val)) {
    const clips = val.map((item) => (item && typeof item === "object" && "node" in item ? (item as { node: unknown }).node : item)) as VisualClip[];
    return { name: label, tracks: [{ name: label, kind: "visual", clips }] };
  }
  if (val && typeof val === "object" && "type" in val) {
    return { name: label, tracks: [{ name: label, kind: "visual", clips: [val as VisualClip] }] };
  }
  return { name: label, tracks: [] };
}

export function expandComponentClip(
  clip: ComponentClip,
  depth = 0,
  options: ExpandComponentOptions = {},
): ExpandedComponent | null {
  if (depth > 16) {
    throw createError(ErrorCode.CC3007, {
      kind: "component",
      id: clip.ref,
      available: "acyclic component definition",
    });
  }

  const fps = options.fps && options.fps > 0 ? options.fps : 30;
  const fallbackTotalDuration = resolveTimeValue(options.totalDuration, fps);
  let timeline: Timeline | undefined = clip.timeline;
  const def = resolveComponentDef(clip.ref, options.registry);
  let autoMirrorAngle = false;

  const rawViews = clip.views ?? def?.views;
  if (rawViews && !clip.timeline) {
    const keys = Object.keys(rawViews);
    const requestedAngle = clip.angle ?? def?.defaultAngle ?? "front";
    const resolved = resolveAngleViewKey(keys, requestedAngle);
    autoMirrorAngle = resolved.autoMirror;
    if (resolved.key !== undefined) {
      const viewEntry = rawViews[resolved.key];
      const built = typeof viewEntry === "function" ? (viewEntry as (p: Record<string, unknown>) => unknown)(clip.props ?? {}) : viewEntry;
      timeline = timelineFromViewEntry(built, `${clip.ref}:${resolved.key}`);
    }
  }
  if (!timeline) {
    if (!def) return null;
    timeline = def.build(clip.props ?? {});
  }

  const ownDuration =
    resolveTimeValue(clip.duration, fps, fallbackTotalDuration) ??
    (clip.end !== undefined
      ? Math.max(0, (resolveTimeValue(clip.end, fps, fallbackTotalDuration) ?? 0) - resolveOffsetSeconds(clip.start, fps, fallbackTotalDuration))
      : undefined) ??
    inferTimelineDuration(timeline, fps, fallbackTotalDuration);

  const effectiveTimeScale = clip.timeScale ?? def?.timeScale;
  const effectiveHoldFrames = clip.holdFrames ?? def?.holdFrames;
  const effectiveTimeStep = clip.timeStep ?? def?.timeStep;
  const effectiveCompositing = (clip as { compositing?: "passthrough" | "isolated" }).compositing ?? def?.compositing;
  const effectiveLoop = clip.loop;
  const effectiveTimeRemap = clip.timeRemap;
  const speedScale = effectiveTimeScale !== undefined && Number.isFinite(effectiveTimeScale) && effectiveTimeScale > 0
    ? effectiveTimeScale
    : 1;

  const visuals: Clip[] = [];
  const audio: Clip[] = [];
  const baseStart = resolveOffsetSeconds(clip.start, fps, fallbackTotalDuration);

  const hoistAudio = (rawAudio: Clip): Clip => {
    const normalized = normalizeChildTiming(rawAudio, fps, ownDuration);
    const localStart = resolveOffsetSeconds((normalized as { start?: number | string }).start, fps, ownDuration);
    const localDur = resolveTimeValue((normalized as { duration?: number | string }).duration, fps, ownDuration);
    const rec = normalized as unknown as Record<string, unknown>;
    const existingSpeed = typeof rec.speed === "number" && Number.isFinite(rec.speed) ? rec.speed : 1;
    return {
      ...rec,
      start: baseStart + localStart / speedScale,
      ...(localDur !== undefined ? { duration: localDur / speedScale } : {}),
      ...(speedScale !== 1 && (rec.type === "audio" || rec.type === "tts") ? { speed: existingSpeed * speedScale } : {}),
      ...(effectiveTimeScale !== undefined && rec.timeScale === undefined ? { timeScale: effectiveTimeScale } : {}),
      ...(effectiveHoldFrames !== undefined && rec.holdFrames === undefined ? { holdFrames: effectiveHoldFrames } : {}),
      ...(effectiveTimeStep !== undefined && rec.timeStep === undefined ? { timeStep: effectiveTimeStep } : {}),
      ...(effectiveLoop !== undefined && rec.loop === undefined ? { loop: effectiveLoop } : {}),
      ...(effectiveTimeRemap !== undefined && rec.timeRemap === undefined ? { timeRemap: effectiveTimeRemap } : {}),
    } as unknown as Clip;
  };

  for (const track of timeline.tracks) {
    const trackOpacity = typeof track.opacity === "number" ? track.opacity : 1;
    for (const rawChild of track.clips) {
      const child = rawChild as Clip;
      if (track.kind === "audio" || isAudioClip(child)) {
        audio.push(hoistAudio(child));
        continue;
      }
      let visual = normalizeChildTiming(child as VisualClip, fps, ownDuration);
      if (visual.type === "component") {
        const nested = expandComponentClip(visual, depth + 1, {
          registry: options.registry,
          fps,
          totalDuration: ownDuration,
        });
        if (!nested) return null;
        for (const a of nested.audio) audio.push(hoistAudio(a));
        visual = nested.group;
      }
      if (trackOpacity < 1) {
        visuals.push({ ...visual, opacity: (visual.opacity ?? 1) * trackOpacity } as Clip);
      } else {
        visuals.push(visual as Clip);
      }
    }
  }

  const rest: Record<string, unknown> = { ...(clip as unknown as Record<string, unknown>) };
  delete rest.ref;
  delete rest.props;
  delete rest.timeline;
  delete rest.views;

  const existingTransform = (rest.transform as Record<string, unknown> | undefined) ?? {};
  const shouldMirror = Boolean(clip.mirrorX || autoMirrorAngle);
  const mirrorPatch = shouldMirror
    ? {
        transform: {
          ...existingTransform,
          scaleX: -(typeof existingTransform.scaleX === "number" ? existingTransform.scaleX : 1),
        },
      }
    : {};

  const group: GroupClip = {
    ...(effectiveCompositing !== undefined ? { compositing: effectiveCompositing } : {}),
    ...(effectiveTimeStep !== undefined ? { timeStep: effectiveTimeStep } : {}),
    ...(effectiveHoldFrames !== undefined ? { holdFrames: effectiveHoldFrames } : {}),
    ...(effectiveTimeScale !== undefined ? { timeScale: effectiveTimeScale } : {}),
    ...(effectiveLoop !== undefined ? { loop: effectiveLoop } : {}),
    ...(effectiveTimeRemap !== undefined ? { timeRemap: effectiveTimeRemap } : {}),
    ...(rest as Omit<ComponentClip, "type" | "ref" | "props" | "timeline">),
    ...mirrorPatch,
    type: "group",
    children: visuals,
  };

  return { group, audio };
}
