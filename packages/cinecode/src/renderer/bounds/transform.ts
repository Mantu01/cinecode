import type { VisualClip } from "../../core/types/index.js";
import type { Transform } from "../shapes/primitives.js";
import { composeTransformMatrix, projectBoundsWithMatrix } from "../transform-matrix.js";
import type { Bounds, ContentBox, Margin } from "./types.js";

/** Mirrors `applyTransform` so measurement and drawing share one transform model. */
export function clipTransform(clip: VisualClip): Transform {
  const t = clip.transform ?? {};
  const flat = clip as {
    readonly x?: number;
    readonly y?: number;
    readonly rotation?: number;
    readonly scale?: number;
    readonly scaleX?: number;
    readonly scaleY?: number;
    readonly pivot?: { readonly x: number; readonly y: number };
    readonly pivotUnit?: "px" | "percent";
    readonly skewX?: number;
    readonly skewY?: number;
  };
  const pivot = t.pivot ?? flat.pivot;
  const pivotUnit = t.pivotUnit ?? flat.pivotUnit;
  const skewX = t.skewX ?? flat.skewX;
  const skewY = t.skewY ?? flat.skewY;
  return {
    translateX: t.x ?? flat.x ?? 0,
    translateY: t.y ?? flat.y ?? 0,
    rotate: t.rotation ?? flat.rotation ?? 0,
    scaleX: t.scaleX ?? flat.scaleX ?? flat.scale ?? 1,
    scaleY: t.scaleY ?? flat.scaleY ?? flat.scale ?? 1,
    anchorX:
      t.anchor === "top-left" || t.anchor === "left" || t.anchor === "bottom-left"
        ? 0
        : t.anchor === "top-right" || t.anchor === "right" || t.anchor === "bottom-right"
          ? 1
          : 0.5,
    anchorY:
      t.anchor === "top-left" || t.anchor === "top" || t.anchor === "top-right"
        ? 0
        : t.anchor === "bottom-left" || t.anchor === "bottom" || t.anchor === "bottom-right"
          ? 1
          : 0.5,
    ...(pivot !== undefined ? { pivot } : {}),
    ...(pivotUnit !== undefined ? { pivotUnit } : {}),
    ...(skewX !== undefined ? { skewX } : {}),
    ...(skewY !== undefined ? { skewY } : {}),
  };
}

export function transformBox(box: ContentBox, transform: Transform): Bounds {
  const m = composeTransformMatrix(transform, box.anchorWidth, box.anchorHeight);
  return projectBoundsWithMatrix(box.bounds, m);
}

export function expandBounds(bounds: Bounds, margin: Margin): Bounds {
  const x = bounds.x - margin.left;
  const y = bounds.y - margin.top;
  return {
    x,
    y,
    width: Math.max(0, bounds.width + margin.left + margin.right),
    height: Math.max(0, bounds.height + margin.top + margin.bottom),
  };
}

export function intersectBounds(a: Bounds, b: Bounds): Bounds | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  if (right <= x || bottom <= y) return null;
  return { x, y, width: right - x, height: bottom - y };
}

/** Snaps a device box outward to whole pixels so antialias coverage stays inside. */
export function pixelAlignedBounds(bounds: Bounds, width: number, height: number): Bounds {
  const x = Math.max(0, Math.floor(bounds.x));
  const y = Math.max(0, Math.floor(bounds.y));
  const right = Math.min(width, Math.ceil(bounds.x + bounds.width));
  const bottom = Math.min(height, Math.ceil(bounds.y + bounds.height));
  return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) };
}

export function unionBounds(rects: readonly Bounds[]): Bounds | null {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const rect of rects) {
    minX = Math.min(minX, rect.x);
    minY = Math.min(minY, rect.y);
    maxX = Math.max(maxX, rect.x + rect.width);
    maxY = Math.max(maxY, rect.y + rect.height);
  }
  if (!Number.isFinite(minX)) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}
