import type { SKRSContext2D } from "@napi-rs/canvas";
import type { VisualClip } from "../core/types/index.js";
import {
  drawSurfaceProjected3d,
  hasPlane3dTransform,
  projectPlane3dPoint,
  resolveTransformPivotPx,
  type Plane3dTransform,
} from "../shared/math2d.js";
import { applyMatrixToPoint, type Matrix2D } from "./transform-matrix.js";
import type { RenderContext } from "./engine-types.js";
import { clipTransform, expandBounds } from "./bounds/transform.js";
import type { ContentBox, Margin } from "./bounds/types.js";

export interface ClipPlane3dSurface {
  readonly surfX: number;
  readonly surfY: number;
  readonly surfW: number;
  readonly surfH: number;
  readonly plane: Plane3dTransform;
}

export function clipUsesPlane3d(clip: VisualClip): boolean {
  if (clip.type === "camera2d" || clip.type === "adjustment") return false;
  return hasPlane3dTransform(clip.transform as Plane3dTransform | undefined);
}

/** Extracts aligned 3D plane projection descriptor and local offscreen surface box for a clip. */
export function resolveClipPlane3d(
  clip: VisualClip,
  box: ContentBox,
  extraMargin: Margin = { left: 2, top: 2, right: 2, bottom: 2 },
): ClipPlane3dSurface | null {
  if (!clipUsesPlane3d(clip)) return null;
  const affine = clipTransform(clip);
  const raw = clip.transform as (Plane3dTransform & { readonly rotateZ?: number }) | undefined;
  const padded = expandBounds(box.bounds, {
    left: box.margin.left + extraMargin.left,
    top: box.margin.top + extraMargin.top,
    right: box.margin.right + extraMargin.right,
    bottom: box.margin.bottom + extraMargin.bottom,
  });
  const surfX = Math.floor(padded.x) - 2;
  const surfY = Math.floor(padded.y) - 2;
  const surfW = Math.max(1, Math.ceil(padded.width) + 4);
  const surfH = Math.max(1, Math.ceil(padded.height) + 4);
  const pivot = resolveTransformPivotPx(affine, box.anchorWidth, box.anchorHeight);
  return {
    surfX,
    surfY,
    surfW,
    surfH,
    plane: {
      x: affine.translateX + surfX,
      y: affine.translateY + surfY,
      z: raw?.z ?? 0,
      rotateX: raw?.rotateX ?? 0,
      rotateY: raw?.rotateY ?? 0,
      rotateZ: raw?.rotateZ ?? affine.rotate,
      scaleX: affine.scaleX,
      scaleY: affine.scaleY,
      scaleZ: raw?.scaleZ ?? 1,
      perspective: raw?.perspective ?? 1000,
      pivotX: pivot.x - surfX,
      pivotY: pivot.y - surfY,
    },
  };
}

/** Projects the 4 corners of a 3D-transformed 2D clip into device/parent coordinates. */
export function projectPlane3dCorners(
  clip: VisualClip,
  box: ContentBox,
  extraMargin: Margin,
  outerMatrix?: Matrix2D,
): readonly { readonly x: number; readonly y: number }[] | null {
  const info = resolveClipPlane3d(clip, box, extraMargin);
  if (!info) return null;
  const corners = [
    [0, 0],
    [info.surfW, 0],
    [info.surfW, info.surfH],
    [0, info.surfH],
  ] as const;
  const pts: { x: number; y: number }[] = [];
  for (const [u, v] of corners) {
    const p = projectPlane3dPoint(u, v, info.surfW, info.surfH, info.plane);
    if (!p) continue;
    pts.push(outerMatrix ? applyMatrixToPoint(outerMatrix, p.x, p.y) : { x: p.x, y: p.y });
  }
  return pts.length > 0 ? pts : [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }];
}

/** Strips outer transform/compositing fields so a clip renders flat into a local offscreen surface. */
export function stripPlane3dForSurface(clip: VisualClip): VisualClip {
  const t = clip.transform ?? {};
  const stripped: Record<string, unknown> = { ...(clip as unknown as Record<string, unknown>) };
  delete stripped.x;
  delete stripped.y;
  delete stripped.rotation;
  delete stripped.scale;
  delete stripped.scaleX;
  delete stripped.scaleY;
  stripped.opacity = 1;
  stripped.blendMode = undefined;
  stripped.blend = undefined;
  stripped.dropShadow = undefined;
  stripped.mask = undefined;
  stripped.transform = {
    ...(t.skewX !== undefined ? { skewX: t.skewX } : {}),
    ...(t.skewY !== undefined ? { skewY: t.skewY } : {}),
    ...(t.anchor !== undefined ? { anchor: t.anchor } : {}),
    ...(t.pivot !== undefined ? { pivot: t.pivot } : {}),
    ...(t.pivotUnit !== undefined ? { pivotUnit: t.pivotUnit } : {}),
  };
  return stripped as unknown as VisualClip;
}

export async function drawClipWithPlane3d(
  ctx: SKRSContext2D,
  clip: VisualClip,
  box: ContentBox,
  context: RenderContext,
  seed: number,
  drawFlat: (targetCtx: SKRSContext2D, flatClip: VisualClip, ctx: RenderContext, s: number) => Promise<void>,
): Promise<void> {
  const info = resolveClipPlane3d(clip, box);
  if (!info) return;
  const entry = context.session.acquireBoundedLayer(info.surfW, info.surfH, {
    dirty: { x: 0, y: 0, width: info.surfW, height: info.surfH },
  });
  try {
    entry.ctx.clearRect(0, 0, info.surfW, info.surfH);
    entry.ctx.save();
    entry.ctx.translate(-info.surfX, -info.surfY);
    await drawFlat(entry.ctx, stripPlane3dForSurface(clip), context, seed);
    entry.ctx.restore();
    drawSurfaceProjected3d(ctx, entry.canvas, info.plane, 8, info.surfW, info.surfH);
  } finally {
    context.session.releaseBoundedLayer(entry);
  }
}
