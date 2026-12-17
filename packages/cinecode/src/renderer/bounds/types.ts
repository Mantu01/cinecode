import type { VisualClip } from "../../core/types/index.js";
import type { Composition } from "../../core/types/index.js";
import type { ComponentRegistry } from "../../core/define/component-registry.js";
import type { Matrix2D } from "../transform-matrix.js";
import type { RenderSession } from "../session.js";

/** Device-space box in composition pixels, after every clip transform. */
export interface Bounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** `null` means the box is unknown and callers must use the full frame. */
export type BoundsResult = Bounds | null;

/** Extra space a draw can touch outside its nominal box. */
export interface Margin {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface BoundsContext {
  readonly width: number;
  readonly height: number;
  readonly frame?: number;
  readonly time?: number;
  readonly session?: RenderSession;
  readonly composition?: Composition;
  readonly extraMatrix?: Matrix2D;
  readonly componentRegistry?: ComponentRegistry;
}

/**
 * Untransformed content box plus the anchor size the draw path uses.
 * `bounds` may start outside `0..anchorWidth` when content overflows its box.
 */
export interface ContentBox {
  readonly bounds: Bounds;
  readonly anchorWidth: number;
  readonly anchorHeight: number;
  /** Size of the rect the draw path receives; differs from the anchor for lines. */
  readonly drawWidth: number;
  readonly drawHeight: number;
  readonly margin: Margin;
}

const misses = new Map<string, number>();

/** Records one unknown-bounds result for a clip type. */
export function recordBoundsMiss(type: string): void {
  misses.set(type, (misses.get(type) ?? 0) + 1);
}

export function missCounts(): Readonly<Record<string, number>> {
  return Object.fromEntries([...misses.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

export function resetMisses(): void {
  misses.clear();
}

export const ZERO_MARGIN: Margin = { left: 0, top: 0, right: 0, bottom: 0 };

export function uniformMargin(pad: number): Margin {
  if (!Number.isFinite(pad) || pad <= 0) return ZERO_MARGIN;
  return { left: pad, top: pad, right: pad, bottom: pad };
}

/** Canvas default `miterLimit`; a sharp join cannot extend past `halfWidth * limit`. */
export const MITER_LIMIT = 10;
/** Right-angle miter reaches `halfWidth * sqrt(2)`. */
export const RIGHT_ANGLE_MITER = Math.SQRT2;

export function strokeMargin(
  stroke: { readonly width: number; readonly lineJoin?: string; readonly miterLimit?: number } | undefined,
  miterFactor = RIGHT_ANGLE_MITER,
): Margin {
  if (!stroke || stroke.width <= 0) return ZERO_MARGIN;
  const half = Math.abs(stroke.width) / 2;
  const limit = Math.min(stroke.miterLimit ?? MITER_LIMIT, MITER_LIMIT);
  const factor =
    stroke.lineJoin === "round" || stroke.lineJoin === "bevel" ? 1 : Math.min(miterFactor, limit);
  const pad = half * factor;
  return { left: pad, top: pad, right: pad, bottom: pad };
}

/** Canvas shadows are device-space, so this margin is applied after the transform. */
export function shadowMargin(
  shadow: { readonly blur: number; readonly offsetX?: number; readonly offsetY?: number } | undefined,
): Margin {
  if (!shadow) return ZERO_MARGIN;
  const spread = 4 * Math.abs(shadow.blur);
  const offsetX = shadow.offsetX ?? 0;
  const offsetY = shadow.offsetY ?? 0;
  return {
    left: spread + Math.max(0, -offsetX),
    top: spread + Math.max(0, -offsetY),
    right: spread + Math.max(0, offsetX),
    bottom: spread + Math.max(0, offsetY),
  };
}

export function dropShadowMargin(clip: VisualClip): Margin {
  if (!clip.dropShadow) return ZERO_MARGIN;
  return shadowMargin({
    blur: clip.dropShadow.blur,
    offsetX: clip.dropShadow.offsetX,
    offsetY: clip.dropShadow.offsetY ?? 8,
  });
}

export function clipShadowMargin(clip: VisualClip): Margin {
  if (clip.type !== "text" && clip.type !== "shape") return ZERO_MARGIN;
  return shadowMargin(clip.shadow);
}

export function combineMargins(a: Margin, b: Margin): Margin {
  return {
    left: Math.max(a.left, b.left),
    top: Math.max(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  };
}
