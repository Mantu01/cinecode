import { parseDurationInput } from "../../core/time-input.js";
import { resolveFps, type Rational } from "../../core/time/rational.js";
import { createError, ErrorCode } from "../../errors/index.js";
import type { AirContainerChild, AirContainerNode, AirDocument, AirLeafNode, AirNode, AirTimeValue, AirTransitionNode } from "../schema.js";

export interface TimeResolveContext {
  readonly mediaDuration?: (src: string) => number | null;
  readonly readingWpm?: number;
  readonly minTextDuration?: number;
  readonly defaultDuration?: number;
}

export function countReadableWords(text: string, lang = "en"): number {
  const segmenter = new Intl.Segmenter(lang, { granularity: "word" });
  let count = 0;
  for (const seg of segmenter.segment(text)) {
    if (seg.isWordLike) count += 1;
  }
  return count;
}

export function computeReadingTimeSeconds(
  text: string,
  options: { readonly readingWpm?: number; readonly minTextDuration?: number; readonly lang?: string } = {},
): number {
  const wpm = Math.max(1, options.readingWpm ?? 180);
  const minDur = Math.max(0.1, options.minTextDuration ?? 1.5);
  const words = countReadableWords(text, options.lang);
  return Math.max(minDur, (words / wpm) * 60);
}

function parseTimeSec(value: AirTimeValue | undefined, fps: number): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "number") return value;
  const parsed = parseDurationInput(value, fps);
  if (!parsed.ok) {
    throw createError(ErrorCode.CC1301, { pointer: "/", reason: `invalid time "${value}"` });
  }
  return parsed.seconds;
}

function boundaryFrame(seconds: number, fps: Rational): number {
  return Math.round((seconds * fps.num) / fps.den);
}

function frameToSec(frame: number, fps: Rational): number {
  return (frame * fps.den) / fps.num;
}

function resolveLeafDuration(
  node: AirLeafNode,
  fps: number,
  ctx: TimeResolveContext,
  lang?: string,
): number {
  const explicit = parseTimeSec(node.for ?? node.duration, fps);
  if (explicit !== undefined && explicit <= 0) {
    throw createError(ErrorCode.CC1305, { pointer: "/", reason: `clip duration must be positive, got ${explicit}` });
  }

  if (node.type === "audio" || node.type === "video") {
    const mediaDur = ctx.mediaDuration?.(node.src) ?? null;
    if (explicit !== undefined) {
      if (mediaDur !== null && explicit > mediaDur + 1e-6 && !node.loop && !node.hold) {
        throw createError(
          ErrorCode.CC1305,
          { pointer: "/", reason: `explicit duration ${explicit}s exceeds media "${node.src}" length (${mediaDur}s)` },
          { fixHint: `Set loop: true, hold: true, or shorten duration to <= ${mediaDur}s.` },
        );
      }
      return explicit;
    }
    if (mediaDur === null) {
      throw createError(
        ErrorCode.CC1305,
        { pointer: "/", reason: `missing duration metadata for "${node.src}"` },
        { fixHint: "Provide an explicit 'for' duration or supply media metadata." },
      );
    }
    return mediaDur;
  }

  if (explicit !== undefined) return explicit;
  if (node.type === "text") {
    return computeReadingTimeSeconds(node.text, {
      readingWpm: ctx.readingWpm,
      minTextDuration: ctx.minTextDuration,
      lang,
    });
  }
  return ctx.defaultDuration ?? 5;
}

interface Span {
  readonly start: number;
  readonly end: number;
}

export function resolveTimePass(air: AirDocument, ctx: TimeResolveContext = {}): AirDocument {
  const fpsFloat = air.fps;
  const fpsRat = resolveFps(fpsFloat);
  const readingWpm = ctx.readingWpm ?? air.readingWpm ?? 180;
  const minTextDuration = ctx.minTextDuration ?? parseTimeSec(air.minTextDuration, fpsFloat) ?? 1.5;
  const defaultDuration = ctx.defaultDuration ?? parseTimeSec(air.defaultDuration, fpsFloat) ?? 5;
  const resolvedCtx: TimeResolveContext = { ...ctx, readingWpm, minTextDuration, defaultDuration };

  const markers = new Map<string, number>();
  if (air.markers) {
    if (Array.isArray(air.markers)) {
      for (const m of air.markers) {
        const sec = m.frame !== undefined ? m.frame / fpsFloat : parseTimeSec(m.time, fpsFloat);
        if (sec !== undefined) markers.set(m.id ?? m.label, sec);
      }
    } else {
      for (const [k, v] of Object.entries(air.markers)) {
        const sec = parseTimeSec(v, fpsFloat);
        if (sec !== undefined) markers.set(k, sec);
      }
    }
  }

  const nodeById = new Map<string, AirNode>();
  const resolvedSpan = new Map<string, Span>();
  const visiting = new Set<string>();

  const registerIds = (node: AirNode): void => {
    if (node.type === "transition") return;
    if (node.id) nodeById.set(node.id, node);
    if ("children" in node) {
      for (const child of node.children) registerIds(child);
    }
  };
  for (const tr of air.tracks) {
    for (const clip of tr.clips) registerIds(clip);
  }

  const resolveRefTime = (ref: string, edge: "start" | "end"): number => {
    if (markers.has(ref)) return markers.get(ref)!;
    const target = nodeById.get(ref);
    if (!target) {
      throw createError(
        ErrorCode.CC1305,
        { pointer: "/", reason: `missing reference "${ref}" in after/during` },
        { fixHint: `Declare marker "${ref}" or a node with id "${ref}".` },
      );
    }
    const span = computeNodeSpan(target, 0);
    return edge === "start" ? span.start : span.end;
  };

  const resolveTransitionDur = (t: AirTransitionNode): number => {
    const d = parseTimeSec(t.duration ?? t.for, fpsFloat) ?? 1;
    if (d <= 0) {
      throw createError(ErrorCode.CC1305, { pointer: "/", reason: `transition duration must be positive, got ${d}s` });
    }
    return d;
  };

  const computeSequenceChildren = (
    children: readonly AirContainerChild[],
    gap: number,
    markerBaseSec: number,
  ): { readonly maxEnd: number; readonly starts: readonly number[] } => {
    const starts: number[] = new Array(children.length).fill(0);
    let cursor = 0;
    let maxEnd = 0;
    let prevSpan: Span | null = null;
    let prevInOverlap = 0;

    for (let i = 0; i < children.length; i += 1) {
      const child = children[i]!;
      if (child.type === "transition") {
        if (i === 0 || i === children.length - 1) {
          throw createError(ErrorCode.CC1305, { pointer: "/", reason: "transition must sit between two sibling clips in a sequence" });
        }
        const next = children[i + 1]!;
        if (next.type === "transition") {
          throw createError(ErrorCode.CC1305, { pointer: "/", reason: "adjacent transition nodes are not allowed in a sequence" });
        }
        const d = resolveTransitionDur(child);
        const prevDur = prevSpan!.end - prevSpan!.start;
        if (d > prevDur + 1e-9) {
          throw createError(ErrorCode.CC1305, { pointer: "/", reason: `transition duration ${d}s exceeds preceding clip duration ${prevDur}s` });
        }
        if (prevInOverlap + d > prevDur + 1e-9) {
          throw createError(ErrorCode.CC1305, { pointer: "/", reason: "two transitions may not overlap each other on the same clip" });
        }
        const nextStart = prevSpan!.end - d;
        starts[i + 1] = nextStart;
        const nextSpan = computeNodeSpan(next, nextStart, markerBaseSec);
        const nextDur = nextSpan.end - nextSpan.start;
        if (d > nextDur + 1e-9) {
          throw createError(ErrorCode.CC1305, { pointer: "/", reason: `transition duration ${d}s exceeds following clip duration ${nextDur}s` });
        }
        cursor = nextSpan.end + gap;
        maxEnd = Math.max(maxEnd, nextSpan.end);
        prevSpan = nextSpan;
        prevInOverlap = d;
        i += 1;
        continue;
      }
      starts[i] = cursor;
      const cSpan = computeNodeSpan(child, cursor, markerBaseSec);
      cursor = cSpan.end + gap;
      maxEnd = Math.max(maxEnd, cSpan.end);
      prevSpan = cSpan;
      prevInOverlap = 0;
    }
    return { maxEnd, starts };
  };

  const computeNodeSpan = (node: AirNode, fallbackStart: number, markerBaseSec = 0): Span => {
    if (node.type === "transition") {
      throw createError(ErrorCode.CC1305, { pointer: "/", reason: "transition node is only valid inside a sequence" });
    }
    if (node.id && resolvedSpan.has(node.id)) return resolvedSpan.get(node.id)!;
    if (node.id) {
      if (visiting.has(node.id)) {
        throw createError(ErrorCode.CC1305, { pointer: "/", reason: `cycle detected in time references involving "${node.id}"` });
      }
      visiting.add(node.id);
    }

    let t0 = fallbackStart;
    const explicitAt = parseTimeSec(node.at ?? node.start, fpsFloat);
    if (explicitAt !== undefined) {
      t0 = explicitAt;
    } else if (node.after !== undefined) {
      t0 = Math.max(0, resolveRefTime(node.after, "end") - markerBaseSec);
    }

    let dur: number;
    if (node.during !== undefined) {
      const [fromRef, toRef] = Array.isArray(node.during) ? node.during : [node.during.from, node.during.to];
      t0 = Math.max(0, resolveRefTime(fromRef, "start") - markerBaseSec);
      const t1 = Math.max(t0, resolveRefTime(toRef, "end") - markerBaseSec);
      dur = t1 - t0;
    } else if ("children" in node) {
      const stagger = parseTimeSec(node.stagger, fpsFloat) ?? 0;
      const gap = typeof node.gap === "number" ? node.gap : 0;
      let maxEnd = 0;
      const childBase = markerBaseSec + t0;
      if (node.type === "sequence") {
        maxEnd = computeSequenceChildren(node.children, gap, childBase).maxEnd;
      } else {
        node.children.forEach((child, idx) => {
          const cSpan = computeNodeSpan(child, idx * stagger, childBase);
          maxEnd = Math.max(maxEnd, cSpan.end);
        });
      }
      const explicitContainerDur = parseTimeSec(node.for ?? node.duration, fpsFloat);
      dur = explicitContainerDur ?? (maxEnd > 0 ? maxEnd : defaultDuration);
    } else {
      dur = resolveLeafDuration(node, fpsFloat, resolvedCtx, air.lang);
    }

    if (t0 < 0) {
      throw createError(ErrorCode.CC1305, { pointer: "/", reason: `negative start time ${t0}s` });
    }
    if (dur <= 0) {
      throw createError(ErrorCode.CC1305, { pointer: "/", reason: `non-positive duration ${dur}s` });
    }

    const span: Span = { start: t0, end: t0 + dur };
    const globalSpan: Span = { start: markerBaseSec + t0, end: markerBaseSec + t0 + dur };
    if (node.id) {
      visiting.delete(node.id);
      resolvedSpan.set(node.id, globalSpan);
    }
    if (node.marker) markers.set(node.marker, globalSpan.end);
    return span;
  };

  const applyNodeTimes = (node: AirNode, parentOffsetSec: number, defaultStartSec: number, globalBaseSec = 0): AirNode => {
    if (node.type === "transition") {
      return { ...node, duration: resolveTransitionDur(node) };
    }
    const span = computeNodeSpan(node, defaultStartSec, globalBaseSec);
    const absStart = parentOffsetSec + span.start;
    const absEnd = parentOffsetSec + span.end;
    const f0 = boundaryFrame(absStart, fpsRat);
    const f1 = Math.max(f0 + 1, boundaryFrame(absEnd, fpsRat));
    const startSec = frameToSec(f0, fpsRat);
    const durSec = frameToSec(f1 - f0, fpsRat);

    if ("children" in node) {
      const stagger = parseTimeSec(node.stagger, fpsFloat) ?? 0;
      const gap = typeof node.gap === "number" ? node.gap : 0;
      const nextGlobal = globalBaseSec + absStart;
      const seqInfo = node.type === "sequence" ? computeSequenceChildren(node.children, gap, nextGlobal) : null;
      const children = node.children.map((child, idx) => {
        if (child.type === "transition") {
          return { ...child, duration: resolveTransitionDur(child) };
        }
        const childDefault = seqInfo ? seqInfo.starts[idx]! : idx * stagger;
        return applyNodeTimes(child, 0, childDefault, nextGlobal) as AirLeafNode;
      });
      const outType: AirContainerNode["type"] =
        node.type === "parallel" || node.type === "scene" ? "group" : node.type;
      const rest: Record<string, unknown> = { ...node };
      delete rest.after;
      delete rest.during;
      delete rest.stagger;
      return {
        ...(rest as Omit<typeof node, "after" | "during" | "stagger" | "type">),
        type: outType,
        at: startSec,
        for: durSec,
        children,
      };
    }

    const rest: Record<string, unknown> = { ...node };
    delete rest.after;
    delete rest.during;
    return {
      ...rest,
      at: startSec,
      for: durSec,
    } as unknown as AirNode;
  };

  let maxCompEnd = 0;
  const tracks = air.tracks.map((tr) => ({
    ...tr,
    clips: tr.clips.map((clip) => {
      const updated = applyNodeTimes(clip, 0, 0);
      if (updated.type !== "transition") {
        const end = (updated.at as number) + (updated.for as number);
        maxCompEnd = Math.max(maxCompEnd, end);
      }
      return updated;
    }),
  }));

  const explicitCompDur = parseTimeSec(air.duration, fpsFloat);
  const compDur = explicitCompDur ?? (maxCompEnd > 0 ? maxCompEnd : defaultDuration);

  return {
    ...air,
    duration: compDur,
    tracks,
  };
}
