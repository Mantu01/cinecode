import type { Point } from "./shapes/index.js";

export interface VariableWidthPathOptions {
  /** Base stroke width in px when `widths` is omitted (default 6). */
  readonly width?: number;
  /** Explicit per-vertex widths or a normalized `[0..1]` width function `(t, pt) => width`. */
  readonly widths?: readonly number[] | ((t: number, point: Point) => number);
  /** Smooth start taper multiplier in `[0, 1]` over `[0, taperStart]` (default 0). */
  readonly taperStart?: number;
  /** Smooth end taper multiplier in `[0, 1]` over `[1 - taperEnd, 1]` (default 0). */
  readonly taperEnd?: number;
  /** Whether the spine polyline is closed (default false). */
  readonly closed?: boolean;
}

export interface VariableWidthRibbon {
  readonly d: string;
  readonly points: readonly Point[];
  readonly bounds: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
}

function resolveWidthAt(
  index: number,
  count: number,
  pt: Point,
  options: VariableWidthPathOptions,
): number {
  const t = count > 1 ? index / (count - 1) : 0;
  let w = options.width ?? 6;
  if (typeof options.widths === "function") {
    w = options.widths(t, pt);
  } else if (Array.isArray(options.widths) && options.widths.length > 0) {
    const pos = t * (options.widths.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(options.widths.length - 1, lo + 1);
    const frac = pos - lo;
    w = (options.widths[lo] ?? w) * (1 - frac) + (options.widths[hi] ?? w) * frac;
  }
  const ts = options.taperStart ?? 0;
  const te = options.taperEnd ?? 0;
  if (ts > 0 && t < ts) {
    w *= Math.sin((t / ts) * (Math.PI / 2));
  }
  if (te > 0 && t > 1 - te) {
    w *= Math.sin(((1 - t) / te) * (Math.PI / 2));
  }
  return Math.max(0.05, Number.isFinite(w) ? w : 1);
}

/**
 * Generates an analytical tapered variable-width ink ribbon polygon + closed SVG path `d`
 * from a spine polyline, ideal for hand-inked anime line art and smear strokes.
 */
export function variableWidthPath(
  spine: readonly Point[],
  options: VariableWidthPathOptions = {},
): VariableWidthRibbon {
  if (spine.length < 2) {
    const p = spine[0] ?? { x: 0, y: 0 };
    const r = (options.width ?? 6) / 2;
    const pts: Point[] = [
      { x: p.x - r, y: p.y - r },
      { x: p.x + r, y: p.y - r },
      { x: p.x + r, y: p.y + r },
      { x: p.x - r, y: p.y + r },
    ];
    return {
      d: `M ${pts[0]!.x} ${pts[0]!.y} L ${pts[1]!.x} ${pts[1]!.y} L ${pts[2]!.x} ${pts[2]!.y} L ${pts[3]!.x} ${pts[3]!.y} Z`,
      points: pts,
      bounds: { x: p.x - r, y: p.y - r, width: r * 2, height: r * 2 },
    };
  }

  const left: Point[] = [];
  const right: Point[] = [];
  const n = spine.length;
  for (let i = 0; i < n; i += 1) {
    const cur = spine[i]!;
    const prev = i > 0 ? spine[i - 1]! : (options.closed ? spine[n - 1]! : cur);
    const next = i < n - 1 ? spine[i + 1]! : (options.closed ? spine[0]! : cur);
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    const nx = -ty;
    const ny = tx;
    const hw = resolveWidthAt(i, n, cur, options) / 2;
    left.push({ x: Number((cur.x + nx * hw).toFixed(3)), y: Number((cur.y + ny * hw).toFixed(3)) });
    right.push({ x: Number((cur.x - nx * hw).toFixed(3)), y: Number((cur.y - ny * hw).toFixed(3)) });
  }

  const points: Point[] = [...left, ...right.reverse()];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }

  const cmds = points.map((pt, idx) => `${idx === 0 ? "M" : "L"} ${pt.x} ${pt.y}`);
  cmds.push("Z");
  return {
    d: cmds.join(" "),
    points,
    bounds: { x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) },
  };
}

export interface CelShadeConfig {
  /** Key light incoming angle in degrees (default -45). */
  readonly lightAngle?: number;
  /** Shadow tint overlay color (default `rgba(18, 22, 48, 0.32)`). */
  readonly shadowColor?: string;
  /** Rim light edge color (default `rgba(255, 248, 220, 0.55)`). */
  readonly rimColor?: string;
  /** Directional shadow offset magnitude in px (default 6). */
  readonly shadowOffset?: number;
  /** Directional rim-highlight width magnitude in px (default 3). */
  readonly rimOffset?: number;
}

/** Computes directional ink shadow + rim light vector offsets for fast multi-pass cel shading. */
export function resolveCelShadeVectors(config: CelShadeConfig = {}): {
  readonly shadowDx: number;
  readonly shadowDy: number;
  readonly rimDx: number;
  readonly rimDy: number;
  readonly shadowColor: string;
  readonly rimColor: string;
} {
  const rad = ((config.lightAngle ?? -45) * Math.PI) / 180;
  const sOff = config.shadowOffset ?? 6;
  const rOff = config.rimOffset ?? 3;
  const lx = Math.cos(rad);
  const ly = Math.sin(rad);
  return {
    shadowDx: Number((-lx * sOff).toFixed(2)),
    shadowDy: Number((-ly * sOff).toFixed(2)),
    rimDx: Number((lx * rOff).toFixed(2)),
    rimDy: Number((ly * rOff).toFixed(2)),
    shadowColor: config.shadowColor ?? "rgba(18, 22, 48, 0.32)",
    rimColor: config.rimColor ?? "rgba(255, 248, 220, 0.55)",
  };
}
