import { resolveSvgPathToSegments } from "../../core/geometry/path-morph.js";
import type { ShapeClip, SolidClip } from "../../core/types/index.js";
import { MITER_LIMIT, strokeMargin, ZERO_MARGIN } from "./margins.js";
import type { Bounds, BoundsContext, ContentBox } from "./types.js";

function frameBox(context: BoundsContext): Bounds {
  return { x: 0, y: 0, width: context.width, height: context.height };
}

function pointsBox(points: readonly { readonly x: number; readonly y: number }[]): Bounds | null {
  if (points.length === 0) return null;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function pathBox(path: NonNullable<ShapeClip["path"]>): Bounds | null {
  // Note: arc radius is not part of the core path type, so arcs make the box unknown
  if (path.some((segment) => segment.command === "arc")) return null;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const segment of path) {
    for (const point of segment.points) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  }
  if (!Number.isFinite(minX)) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** A solid or sized shape draws its own box; an unsized one fills the frame. */
export function measureShapeClip(
  clip: SolidClip | ShapeClip,
  context: BoundsContext,
): ContentBox | null {
  let bounds: Bounds;
  if (clip.type === "shape" && clip.shapeType === "polygon" && clip.points) {
    bounds = pointsBox(clip.points) ?? frameBox(context);
  } else if (clip.type === "shape" && clip.shapeType === "path" && (clip.path || clip.d)) {
    const segs = clip.path ?? resolveSvgPathToSegments(clip.d!);
    bounds = pathBox(segs) ?? frameBox(context);
  } else if (clip.width !== undefined && clip.height !== undefined) {
    bounds = { x: 0, y: 0, width: clip.width, height: clip.height };
  } else {
    bounds = frameBox(context);
  }
  // Note: drawLine passes only the line length as its transform anchor height
  const anchorHeight = clip.type === "shape" && clip.shapeType === "line" ? 1 : bounds.height;
  // Note: open polygons and paths can form arbitrarily sharp miter joins
  const openJoints = clip.type === "shape" && (clip.shapeType === "polygon" || clip.shapeType === "path");
  const stroke = clip.type === "shape" ? strokeMargin(clip.stroke, openJoints ? MITER_LIMIT : undefined) : ZERO_MARGIN;
  return {
    bounds,
    anchorWidth: bounds.width,
    anchorHeight,
    drawWidth: bounds.width,
    drawHeight: bounds.height,
    margin: stroke,
  };
}
