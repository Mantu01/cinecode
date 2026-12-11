import { Path2D } from "@napi-rs/canvas";
import type { SKRSContext2D } from "@napi-rs/canvas";
import type { PathSegment } from "../../core/types/clips-base.js";

export type MaskShape =
  | { readonly kind: "rectangle"; readonly x: number; readonly y: number; readonly width: number; readonly height: number }
  | { readonly kind: "ellipse"; readonly cx: number; readonly cy: number; readonly radiusX: number; readonly radiusY: number }
  | { readonly kind: "path"; readonly path: Path2D; readonly segments?: readonly PathSegment[] };

export interface Mask {
  readonly kind: "shape" | "path";
  readonly shape: MaskShape;
  readonly invert: boolean;
}

export function traceSegmentsOnPath(
  target: Pick<Path2D, "moveTo" | "lineTo" | "bezierCurveTo" | "quadraticCurveTo" | "arc" | "closePath">,
  segments: readonly PathSegment[],
): void {
  for (const seg of segments) {
    const p0 = seg.points[0];
    switch (seg.command) {
      case "move":
        if (p0) target.moveTo(p0.x, p0.y);
        break;
      case "line":
        if (p0) target.lineTo(p0.x, p0.y);
        break;
      case "cubic": {
        const p1 = seg.points[1];
        const p2 = seg.points[2];
        if (p0 && p1 && p2) target.bezierCurveTo(p0.x, p0.y, p1.x, p1.y, p2.x, p2.y);
        break;
      }
      case "quad": {
        const p1 = seg.points[1];
        if (p0 && p1) target.quadraticCurveTo(p0.x, p0.y, p1.x, p1.y);
        break;
      }
      case "arc": {
        const p1 = seg.points[1];
        const radius = p1 ? Math.hypot(p1.x - (p0?.x ?? 0), p1.y - (p0?.y ?? 0)) : 10;
        if (p0) target.arc(p0.x, p0.y, radius, 0, Math.PI * 2);
        break;
      }
      case "close":
        target.closePath();
        break;
    }
  }
}

export function applyMaskToContext(ctx: SKRSContext2D, mask: Mask, width: number, height: number): void {
  if (mask.shape.kind === "path") {
    if (mask.invert) {
      if (mask.shape.segments && mask.shape.segments.length > 0) {
        ctx.beginPath();
        ctx.rect(0, 0, width, height);
        traceSegmentsOnPath(ctx, mask.shape.segments);
        ctx.clip("evenodd");
      } else {
        const inverted = new Path2D();
        inverted.rect(0, 0, width, height);
        inverted.addPath(mask.shape.path);
        ctx.clip(inverted, "evenodd");
      }
    } else {
      ctx.clip(mask.shape.path);
    }
    return;
  }

  ctx.beginPath();
  if (mask.shape.kind === "rectangle") {
    ctx.rect(mask.shape.x, mask.shape.y, mask.shape.width, mask.shape.height);
  } else if (mask.shape.kind === "ellipse") {
    ctx.ellipse(mask.shape.cx, mask.shape.cy, mask.shape.radiusX, mask.shape.radiusY, 0, 0, Math.PI * 2);
  }
  if (mask.invert) {
    ctx.rect(0, 0, width, height);
    ctx.clip("evenodd");
  } else {
    ctx.clip();
  }
}

