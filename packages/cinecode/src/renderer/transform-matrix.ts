/** 2D affine transform matrix `[a, b, c, d, tx, ty]` in Canvas 2D column-major order. */
export type Matrix2D = readonly [number, number, number, number, number, number];

export const IDENTITY_MATRIX: Matrix2D = [1, 0, 0, 1, 0, 0];

export interface AffineTransformInput {
  readonly translateX: number;
  readonly translateY: number;
  readonly rotate: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly pivot?: { readonly x: number; readonly y: number };
  readonly pivotUnit?: "px" | "percent";
  readonly skewX?: number;
  readonly skewY?: number;
}

export interface RectBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function safeTanDeg(degrees: number | undefined): number {
  if (degrees === undefined || degrees === 0 || !Number.isFinite(degrees)) return 0;
  const rad = (degrees * Math.PI) / 180;
  const c = Math.cos(rad);
  if (Math.abs(c) < 1e-6) return (Math.sin(rad) >= 0 ? 1 : -1) * 1e6;
  return Math.tan(rad);
}

/** Resolves the pivot origin in local pixel space from explicit pivot or anchor defaults. */
export function resolveTransformPivotPx(
  transform: AffineTransformInput,
  width: number,
  height: number,
): { readonly x: number; readonly y: number } {
  if (transform.pivot !== undefined) {
    if (transform.pivotUnit === "percent") {
      return {
        x: (transform.pivot.x / 100) * width,
        y: (transform.pivot.y / 100) * height,
      };
    }
    return { x: transform.pivot.x, y: transform.pivot.y };
  }
  return {
    x: transform.anchorX * width,
    y: transform.anchorY * height,
  };
}

/**
 * Multiplies two Canvas 2D affine matrices (`m1 * m2`), so `m2` applies first in local coordinates
 * and `m1` places it into parent/world space.
 */
export function multiplyMatrices(m1: Matrix2D, m2: Matrix2D): Matrix2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

/**
 * Computes deterministic affine matrix:
 * `translate(originX + x, originY + y) * rotate(deg) * skew(tan(skewX), tan(skewY)) * scale(sx, sy) * translate(-pivotPxX, -pivotPxY)`.
 */
export function composeTransformMatrix(
  transform: AffineTransformInput,
  width: number,
  height: number,
): Matrix2D {
  const pivot = resolveTransformPivotPx(transform, width, height);
  const px = pivot.x;
  const py = pivot.y;
  const originTx = px + transform.translateX;
  const originTy = py + transform.translateY;

  const rad = (transform.rotate * Math.PI) / 180;
  const cos = transform.rotate === 0 ? 1 : Math.cos(rad);
  const sin = transform.rotate === 0 ? 0 : Math.sin(rad);
  const kx = safeTanDeg(transform.skewX);
  const ky = safeTanDeg(transform.skewY);
  const sx = transform.scaleX;
  const sy = transform.scaleY;

  const a = sx * (cos - sin * ky);
  const b = sx * (sin + cos * ky);
  const c = sy * (cos * kx - sin);
  const d = sy * (sin * kx + cos);
  const tx = originTx - (a * px + c * py);
  const ty = originTy - (b * px + d * py);

  return [a, b, c, d, tx, ty];
}

/** Projects a local 2D point `{ x, y }` through a 2D affine matrix. */
export function applyMatrixToPoint(
  matrix: Matrix2D,
  x: number,
  y: number,
): { readonly x: number; readonly y: number } {
  return {
    x: matrix[0] * x + matrix[2] * y + matrix[4],
    y: matrix[1] * x + matrix[3] * y + matrix[5],
  };
}

/** Transforms the 4 corners of a rectangle through an affine matrix. */
export function transformCornersWithMatrix(
  bounds: RectBounds,
  matrix: Matrix2D,
): readonly { readonly x: number; readonly y: number }[] {
  const x0 = bounds.x;
  const y0 = bounds.y;
  const x1 = bounds.x + bounds.width;
  const y1 = bounds.y + bounds.height;
  return [
    applyMatrixToPoint(matrix, x0, y0),
    applyMatrixToPoint(matrix, x1, y0),
    applyMatrixToPoint(matrix, x1, y1),
    applyMatrixToPoint(matrix, x0, y1),
  ];
}

/** Computes axis-aligned tight bounding box of a rectangle transformed by a 2D affine matrix. */
export function projectBoundsWithMatrix(bounds: RectBounds, matrix: Matrix2D): RectBounds {
  const corners = transformCornersWithMatrix(bounds, matrix);
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const pt of corners) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

/** Applies a 2D affine matrix to a Canvas 2D context when not identity. */
export function applyMatrixToContext(
  ctx: { transform(a: number, b: number, c: number, d: number, e: number, f: number): void },
  matrix: Matrix2D,
): void {
  if (matrix === IDENTITY_MATRIX) return;
  ctx.transform(matrix[0], matrix[1], matrix[2], matrix[3], matrix[4], matrix[5]);
}
