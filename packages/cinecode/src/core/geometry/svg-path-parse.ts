import type { PathSegment } from "../types/clips-base.js";
import type { Point } from "../types/visual.js";

export interface CubicBezierSegment {
  readonly p0: Point;
  readonly p1: Point;
  readonly p2: Point;
  readonly p3: Point;
}

export interface BezierContour {
  readonly segments: readonly CubicBezierSegment[];
  readonly closed: boolean;
}

export type MorphShapeInput = string | readonly PathSegment[] | readonly Point[];

const SVG_CMD_RE = /[AaCcHhLlMmQqSsTtVvZz]/;
export const ZERO_CUBIC_SEG: CubicBezierSegment = { p0: { x: 0, y: 0 }, p1: { x: 0, y: 0 }, p2: { x: 0, y: 0 }, p3: { x: 0, y: 0 } };

export function lerpPoint(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

export function pointDistSq(a: Point, b: Point): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

function lineToCubic(p0: Point, p3: Point): CubicBezierSegment {
  return { p0, p1: lerpPoint(p0, p3, 1 / 3), p2: lerpPoint(p0, p3, 2 / 3), p3 };
}

function quadToCubic(p0: Point, q1: Point, p3: Point): CubicBezierSegment {
  return {
    p0,
    p1: { x: p0.x + (2 / 3) * (q1.x - p0.x), y: p0.y + (2 / 3) * (q1.y - p0.y) },
    p2: { x: p3.x + (2 / 3) * (q1.x - p3.x), y: p3.y + (2 / 3) * (q1.y - p3.y) },
    p3,
  };
}

function arcToCubics(
  p0: Point,
  rxIn: number,
  ryIn: number,
  xAxisRotDeg: number,
  largeArc: boolean,
  sweep: boolean,
  p3: Point,
): CubicBezierSegment[] {
  if (pointDistSq(p0, p3) < 1e-10) return [];
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx < 1e-6 || ry < 1e-6) return [lineToCubic(p0, p3)];

  const phi = (xAxisRotDeg * Math.PI) / 180;
  const cPhi = Math.cos(phi);
  const sPhi = Math.sin(phi);
  const dx2 = (p0.x - p3.x) * 0.5;
  const dy2 = (p0.y - p3.y) * 0.5;
  const x1p = cPhi * dx2 + sPhi * dy2;
  const y1p = -sPhi * dx2 + cPhi * dy2;

  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lam > 1) {
    const scale = Math.sqrt(lam);
    rx *= scale;
    ry *= scale;
  }

  const rxSq = rx * rx, rySq = ry * ry;
  const num = Math.max(0, rxSq * rySq - rxSq * y1p * y1p - rySq * x1p * x1p);
  const den = rxSq * y1p * y1p + rySq * x1p * x1p;
  const k = den > 1e-12 ? Math.sqrt(num / den) * (largeArc === sweep ? -1 : 1) : 0;
  const cxp = k * ((rx * y1p) / ry);
  const cyp = k * (-(ry * x1p) / rx);
  const cx = cPhi * cxp - sPhi * cyp + (p0.x + p3.x) * 0.5;
  const cy = sPhi * cxp + cPhi * cyp + (p0.y + p3.y) * 0.5;

  const vecAngle = (ux: number, uy: number, vx: number, vy: number): number => {
    const dot = ux * vx + uy * vy;
    const len = Math.sqrt((ux * ux + uy * uy) * (vx * vx + vy * vy)) || 1;
    return (ux * vy - uy * vx < 0 ? -1 : 1) * Math.acos(Math.max(-1, Math.min(1, dot / len)));
  };
  const theta1 = vecAngle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dTheta = vecAngle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && dTheta > 0) dTheta -= Math.PI * 2;
  if (sweep && dTheta < 0) dTheta += Math.PI * 2;

  const count = Math.max(1, Math.ceil(Math.abs(dTheta) / (Math.PI * 0.5)));
  const step = dTheta / count;
  const alpha = (4 / 3) * Math.tan(step * 0.25);
  const mapPt = (ux: number, uy: number): Point => ({
    x: cx + cPhi * rx * ux - sPhi * ry * uy,
    y: cy + sPhi * rx * ux + cPhi * ry * uy,
  });

  const out: CubicBezierSegment[] = [];
  let prev = p0;
  for (let i = 0; i < count; i++) {
    const t0 = theta1 + i * step, t1 = t0 + step;
    const c0 = Math.cos(t0), s0 = Math.sin(t0), c1 = Math.cos(t1), s1 = Math.sin(t1);
    const end = i === count - 1 ? p3 : mapPt(c1, s1);
    out.push({
      p0: prev,
      p1: mapPt(c0 - alpha * s0, s0 + alpha * c0),
      p2: mapPt(c1 + alpha * s1, s1 - alpha * c1),
      p3: end,
    });
    prev = end;
  }
  return out;
}

function readNum(src: string, pos: { i: number }): number | null {
  while (pos.i < src.length && /[\s,]/.test(src[pos.i]!)) pos.i++;
  const m = /^[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/.exec(src.slice(pos.i));
  if (!m) return null;
  pos.i += m[0].length;
  return Number(m[0]);
}

function readFlag(src: string, pos: { i: number }): number | null {
  while (pos.i < src.length && /[\s,]/.test(src[pos.i]!)) pos.i++;
  const ch = src[pos.i];
  if (ch !== "0" && ch !== "1") return null;
  pos.i += 1;
  return ch === "1" ? 1 : 0;
}

/** Parses an SVG `d` string (`M/L/H/V/C/S/Q/T/A/Z`) into absolute cubic Bezier contours. */
export function parseSvgPathToContours(d: string): BezierContour[] {
  const contours: BezierContour[] = [];
  let segs: CubicBezierSegment[] = [];
  let cur: Point = { x: 0, y: 0 };
  let start: Point = { x: 0, y: 0 };
  let lastC2: Point | null = null;
  let lastQ1: Point | null = null;
  const pos = { i: 0 };
  let cmd = "";

  const flushContour = (closed: boolean): void => {
    if (segs.length > 0) { contours.push({ segments: segs, closed }); segs = []; }
  };

  while (pos.i < d.length) {
    while (pos.i < d.length && /[\s,]/.test(d[pos.i]!)) pos.i++;
    if (pos.i >= d.length) break;
    if (SVG_CMD_RE.test(d[pos.i]!)) {
      cmd = d[pos.i++]!;
      if (cmd === "Z" || cmd === "z") {
        if (pointDistSq(cur, start) > 1e-8) segs.push(lineToCubic(cur, start));
        cur = start;
        flushContour(true);
        lastC2 = null; lastQ1 = null; cmd = "";
        continue;
      }
    }
    if (!cmd) { pos.i++; continue; }
    const rel = cmd === cmd.toLowerCase(), upper = cmd.toUpperCase();
    const ox = rel ? cur.x : 0, oy = rel ? cur.y : 0;

    if (upper === "M") {
      const x = readNum(d, pos), y = readNum(d, pos);
      if (x === null || y === null) break;
      flushContour(false);
      cur = { x: ox + x, y: oy + y }; start = cur; lastC2 = null; lastQ1 = null;
      cmd = rel ? "l" : "L";
    } else if (upper === "L") {
      const x = readNum(d, pos), y = readNum(d, pos);
      if (x === null || y === null) break;
      const p3 = { x: ox + x, y: oy + y };
      segs.push(lineToCubic(cur, p3)); cur = p3; lastC2 = null; lastQ1 = null;
    } else if (upper === "H" || upper === "V") {
      const v = readNum(d, pos);
      if (v === null) break;
      const p3 = upper === "H" ? { x: ox + v, y: cur.y } : { x: cur.x, y: oy + v };
      segs.push(lineToCubic(cur, p3)); cur = p3; lastC2 = null; lastQ1 = null;
    } else if (upper === "C") {
      const x1 = readNum(d, pos), y1 = readNum(d, pos), x2 = readNum(d, pos), y2 = readNum(d, pos), x = readNum(d, pos), y = readNum(d, pos);
      if (x1 === null || y1 === null || x2 === null || y2 === null || x === null || y === null) break;
      const p2 = { x: ox + x2, y: oy + y2 }, p3 = { x: ox + x, y: oy + y };
      segs.push({ p0: cur, p1: { x: ox + x1, y: oy + y1 }, p2, p3 });
      lastC2 = p2; lastQ1 = null; cur = p3;
    } else if (upper === "S") {
      const x2 = readNum(d, pos), y2 = readNum(d, pos), x = readNum(d, pos), y = readNum(d, pos);
      if (x2 === null || y2 === null || x === null || y === null) break;
      const p1 = lastC2 ? { x: 2 * cur.x - lastC2.x, y: 2 * cur.y - lastC2.y } : cur;
      const p2 = { x: ox + x2, y: oy + y2 }, p3 = { x: ox + x, y: oy + y };
      segs.push({ p0: cur, p1, p2, p3 });
      lastC2 = p2; lastQ1 = null; cur = p3;
    } else if (upper === "Q") {
      const x1 = readNum(d, pos), y1 = readNum(d, pos), x = readNum(d, pos), y = readNum(d, pos);
      if (x1 === null || y1 === null || x === null || y === null) break;
      const q1 = { x: ox + x1, y: oy + y1 }, p3 = { x: ox + x, y: oy + y };
      segs.push(quadToCubic(cur, q1, p3)); lastQ1 = q1; lastC2 = null; cur = p3;
    } else if (upper === "T") {
      const x = readNum(d, pos), y = readNum(d, pos);
      if (x === null || y === null) break;
      const q1: Point = lastQ1 ? { x: 2 * cur.x - lastQ1.x, y: 2 * cur.y - lastQ1.y } : cur;
      const p3 = { x: ox + x, y: oy + y };
      segs.push(quadToCubic(cur, q1, p3)); lastQ1 = q1; lastC2 = null; cur = p3;
    } else if (upper === "A") {
      const rx = readNum(d, pos), ry = readNum(d, pos), rot = readNum(d, pos);
      const large = readFlag(d, pos), sweep = readFlag(d, pos);
      const x = readNum(d, pos), y = readNum(d, pos);
      if (rx === null || ry === null || rot === null || large === null || sweep === null || x === null || y === null) break;
      const p3 = { x: ox + x, y: oy + y };
      segs.push(...arcToCubics(cur, rx, ry, rot, large === 1, sweep === 1, p3));
      cur = p3; lastC2 = null; lastQ1 = null;
    }
  }
  flushContour(false);
  return contours.length > 0 ? contours : [{ segments: [ZERO_CUBIC_SEG], closed: true }];
}

/** Converts SVG `d`, `PathSegment[]`, or polygon `Point[]` into normalized cubic Bezier contours. */
export function normalizePathInputToContours(input: MorphShapeInput): BezierContour[] {
  if (typeof input === "string") return parseSvgPathToContours(input);
  if (input.length === 0) return [{ segments: [ZERO_CUBIC_SEG], closed: true }];
  const first = input[0]!;
  if ("x" in first && "y" in first) {
    const pts = input as readonly Point[];
    const segs: CubicBezierSegment[] = [];
    for (let i = 0; i < pts.length; i++) segs.push(lineToCubic(pts[i]!, pts[(i + 1) % pts.length]!));
    return [{ segments: segs.length > 0 ? segs : [ZERO_CUBIC_SEG], closed: true }];
  }
  const contours: BezierContour[] = [];
  let segs: CubicBezierSegment[] = [];
  let cur: Point = { x: 0, y: 0 }, start: Point = { x: 0, y: 0 };
  for (const seg of input as readonly PathSegment[]) {
    if (seg.command === "move" && seg.points[0]) {
      if (segs.length > 0) contours.push({ segments: segs, closed: false });
      segs = []; cur = seg.points[0]; start = cur;
    } else if (seg.command === "line" && seg.points[0]) {
      segs.push(lineToCubic(cur, seg.points[0])); cur = seg.points[0];
    } else if (seg.command === "quad" && seg.points[0] && seg.points[1]) {
      segs.push(quadToCubic(cur, seg.points[0], seg.points[1])); cur = seg.points[1];
    } else if (seg.command === "cubic" && seg.points[0] && seg.points[1] && seg.points[2]) {
      segs.push({ p0: cur, p1: seg.points[0], p2: seg.points[1], p3: seg.points[2] }); cur = seg.points[2];
    } else if (seg.command === "close") {
      if (pointDistSq(cur, start) > 1e-8) segs.push(lineToCubic(cur, start));
      contours.push({ segments: segs.length > 0 ? segs : [ZERO_CUBIC_SEG], closed: true });
      segs = []; cur = start;
    }
  }
  if (segs.length > 0) contours.push({ segments: segs, closed: false });
  return contours.length > 0 ? contours : [{ segments: [ZERO_CUBIC_SEG], closed: true }];
}
