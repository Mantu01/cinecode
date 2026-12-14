import type { EasingDescriptor } from "../types/easing.js";
import type { PathSegment } from "../types/clips-base.js";
import type { Point } from "../types/visual.js";
import { namedEasingDescriptor } from "../easing/curve.js";
import { keyframeProgress } from "../keyframes/interpolate.js";
import { type FrameConversion, createConversion, timeInputToFrames } from "../time/convert.js";
import {
  lerpPoint,
  normalizePathInputToContours,
  parseSvgPathToContours,
  pointDistSq,
  ZERO_CUBIC_SEG,
  type BezierContour,
  type CubicBezierSegment,
  type MorphShapeInput,
} from "./svg-path-parse.js";

export { parseSvgPathToContours, normalizePathInputToContours, type BezierContour, type CubicBezierSegment, type MorphShapeInput };

export interface MorphKeyframe {
  readonly at: number | string;
  readonly d?: string;
  readonly path?: readonly PathSegment[];
  readonly points?: readonly Point[];
  readonly easing?: EasingDescriptor | string;
}

const STATIC_D_CACHE = new Map<string, readonly PathSegment[]>();

function cubicLength(s: CubicBezierSegment): number {
  let len = 0;
  let px = s.p0.x;
  let py = s.p0.y;
  for (let i = 1; i <= 8; i++) {
    const t = i / 8, mt = 1 - t;
    const x = mt * mt * mt * s.p0.x + 3 * mt * mt * t * s.p1.x + 3 * mt * t * t * s.p2.x + t * t * t * s.p3.x;
    const y = mt * mt * mt * s.p0.y + 3 * mt * mt * t * s.p1.y + 3 * mt * t * t * s.p2.y + t * t * t * s.p3.y;
    len += Math.hypot(x - px, y - py);
    px = x;
    py = y;
  }
  return len;
}

function splitCubicHalf(s: CubicBezierSegment): [CubicBezierSegment, CubicBezierSegment] {
  const m01 = lerpPoint(s.p0, s.p1, 0.5);
  const m12 = lerpPoint(s.p1, s.p2, 0.5);
  const m23 = lerpPoint(s.p2, s.p3, 0.5);
  const m012 = lerpPoint(m01, m12, 0.5);
  const m123 = lerpPoint(m12, m23, 0.5);
  const mid = lerpPoint(m012, m123, 0.5);
  return [
    { p0: s.p0, p1: m01, p2: m012, p3: mid },
    { p0: mid, p1: m123, p2: m23, p3: s.p3 },
  ];
}

function subdivideToCount(segs: readonly CubicBezierSegment[], count: number): CubicBezierSegment[] {
  const out = [...segs];
  const lens = out.map(cubicLength);
  while (out.length < count) {
    let bestIdx = 0;
    let bestLen = -1;
    for (let i = 0; i < lens.length; i++) {
      if (lens[i]! > bestLen) { bestLen = lens[i]!; bestIdx = i; }
    }
    const [left, right] = splitCubicHalf(out[bestIdx]!);
    out.splice(bestIdx, 1, left, right);
    lens.splice(bestIdx, 1, cubicLength(left), cubicLength(right));
  }
  return out;
}

function alignClosedRotation(a: readonly CubicBezierSegment[], b: readonly CubicBezierSegment[]): readonly CubicBezierSegment[] {
  const n = a.length;
  const rev = [...b].reverse().map((s) => ({ p0: s.p3, p1: s.p2, p2: s.p1, p3: s.p0 }));
  let best = b;
  let bestCost = Infinity;
  for (const cand of [b, rev]) {
    for (let k = 0; k < n; k++) {
      let cost = 0;
      for (let i = 0; i < n; i++) cost += pointDistSq(a[i]!.p0, cand[(i + k) % n]!.p0);
      if (cost < bestCost) {
        bestCost = cost;
        best = [...cand.slice(k), ...cand.slice(0, k)];
      }
    }
  }
  return best;
}

/** Resamples and cyclically aligns two path inputs into matched cubic Bezier contour pairs. */
export function subdividePathPair(
  fromInput: MorphShapeInput,
  toInput: MorphShapeInput,
): { readonly from: readonly BezierContour[]; readonly to: readonly BezierContour[] } {
  const aRaw = normalizePathInputToContours(fromInput);
  const bRaw = normalizePathInputToContours(toInput);
  const maxC = Math.max(aRaw.length, bRaw.length);
  const padContour = (list: readonly BezierContour[]): BezierContour[] => {
    const out = [...list];
    const template = out[out.length - 1] ?? { segments: [ZERO_CUBIC_SEG], closed: true };
    const anchor = template.segments[0]?.p0 ?? { x: 0, y: 0 };
    const degenerate: CubicBezierSegment = { p0: anchor, p1: anchor, p2: anchor, p3: anchor };
    while (out.length < maxC) out.push({ segments: [degenerate], closed: template.closed });
    return out;
  };
  const aList = padContour(aRaw);
  const bList = padContour(bRaw);
  const from: BezierContour[] = [];
  const to: BezierContour[] = [];
  for (let i = 0; i < maxC; i++) {
    const a = aList[i]!;
    const b = bList[i]!;
    const n = Math.max(a.segments.length, b.segments.length);
    const aSegs = subdivideToCount(a.segments, n);
    const bSegsRaw = subdivideToCount(b.segments, n);
    const bSegs = a.closed || b.closed ? alignClosedRotation(aSegs, bSegsRaw) : bSegsRaw;
    from.push({ segments: aSegs, closed: a.closed || b.closed });
    to.push({ segments: bSegs, closed: a.closed || b.closed });
  }
  return { from, to };
}

/** Converts normalized cubic Bezier contours directly into engine `PathSegment[]`. */
export function contoursToPathSegments(contours: readonly BezierContour[]): PathSegment[] {
  const out: PathSegment[] = [];
  for (const contour of contours) {
    if (contour.segments.length === 0) continue;
    out.push({ command: "move", points: [contour.segments[0]!.p0] });
    for (const seg of contour.segments) {
      out.push({ command: "cubic", points: [seg.p1, seg.p2, seg.p3] });
    }
    if (contour.closed) out.push({ command: "close", points: [] });
  }
  return out;
}

/** Converts an SVG `d` path string into cached cubic `PathSegment[]`. */
export function resolveSvgPathToSegments(d: string): readonly PathSegment[] {
  let cached = STATIC_D_CACHE.get(d);
  if (!cached) {
    if (STATIC_D_CACHE.size > 512) STATIC_D_CACHE.clear();
    cached = contoursToPathSegments(parseSvgPathToContours(d));
    STATIC_D_CACHE.set(d, cached);
  }
  return cached;
}

/** Evaluates `ShapeClip.morphKeyframes` at a quantized clip-local frame. */
export function resolveMorphKeyframes(
  keyframes: readonly MorphKeyframe[],
  localFrame: number,
  fps: number,
  conversion: FrameConversion = createConversion(fps),
): readonly PathSegment[] {
  const parsed = keyframes
    .map((k) => ({
      atFrames: typeof k.at === "number" ? Math.round(k.at * fps) : timeInputToFrames(k.at, conversion),
      input: (k.d ?? k.path ?? k.points ?? "") as MorphShapeInput,
      easing: typeof k.easing === "string" ? (namedEasingDescriptor(k.easing) ?? undefined) : k.easing,
    }))
    .sort((a, b) => a.atFrames - b.atFrames);
  if (parsed.length === 0) return [];
  if (localFrame <= parsed[0]!.atFrames) return contoursToPathSegments(normalizePathInputToContours(parsed[0]!.input));
  const last = parsed[parsed.length - 1]!;
  if (localFrame >= last.atFrames) return contoursToPathSegments(normalizePathInputToContours(last.input));
  let idx = 0;
  for (let i = 1; i < parsed.length; i++) {
    if (parsed[i]!.atFrames > localFrame) { idx = i - 1; break; }
  }
  const fromKf = parsed[idx]!;
  const toKf = parsed[idx + 1]!;
  const span = toKf.atFrames - fromKf.atFrames;
  const rawT = span > 0 ? Math.min(1, Math.max(0, (localFrame - fromKf.atFrames) / span)) : 1;
  const eased = keyframeProgress(undefined, fromKf.easing, fps)(rawT);
  const t = Number.isFinite(eased) ? Math.min(1, Math.max(0, eased)) : rawT;
  const pair = subdividePathPair(fromKf.input, toKf.input);
  const blended: BezierContour[] = pair.from.map((fc, ci) => {
    const tc = pair.to[ci]!;
    return {
      closed: fc.closed,
      segments: fc.segments.map((fs, si) => {
        const ts = tc.segments[si]!;
        return {
          p0: lerpPoint(fs.p0, ts.p0, t),
          p1: lerpPoint(fs.p1, ts.p1, t),
          p2: lerpPoint(fs.p2, ts.p2, t),
          p3: lerpPoint(fs.p3, ts.p3, t),
        };
      }),
    };
  });
  return contoursToPathSegments(blended);
}
