import type { VisualClip } from "../../core/types/index.js";
import type { Margin } from "./types.js";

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
