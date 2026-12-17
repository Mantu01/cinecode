/** Shared 2D affine transforms, rectangle geometry, and perspective-projected 3D plane warps. */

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

export type RectFitMode = "contain" | "cover" | "fill" | "none" | "scale-down";

export interface Plane3dTransform {
  readonly x?: number;
  readonly y?: number;
  readonly z?: number;
  readonly rotateX?: number;
  readonly rotateY?: number;
  readonly rotateZ?: number;
  readonly scaleX?: number;
  readonly scaleY?: number;
  readonly scaleZ?: number;
  readonly perspective?: number;
  readonly pivotX?: number;
  readonly pivotY?: number;
}

export interface CanvasDrawSurface {
  readonly width: number;
  readonly height: number;
}

export interface TriangleDrawTarget {
  save(): void;
  restore(): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
  clip(): void;
  transform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  drawImage(image: unknown, dx: number, dy: number): void;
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
      return { x: (transform.pivot.x / 100) * width, y: (transform.pivot.y / 100) * height };
    }
    return { x: transform.pivot.x, y: transform.pivot.y };
  }
  return { x: transform.anchorX * width, y: transform.anchorY * height };
}

/** Multiplies two Canvas 2D affine matrices (`m1 * m2`). */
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

/** Computes a deterministic Canvas 2D affine matrix from transform parameters. */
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
  return [a, b, c, d, originTx - (a * px + c * py), originTy - (b * px + d * py)];
}

/** Projects a local 2D point `{ x, y }` through a 2D affine matrix. */
export function applyMatrixToPoint(
  matrix: Matrix2D,
  x: number,
  y: number,
): { readonly x: number; readonly y: number } {
  return { x: matrix[0] * x + matrix[2] * y + matrix[4], y: matrix[1] * x + matrix[3] * y + matrix[5] };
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
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** Applies a 2D affine matrix to a Canvas 2D context when not identity. */
export function applyMatrixToContext(
  ctx: { transform(a: number, b: number, c: number, d: number, e: number, f: number): void },
  matrix: Matrix2D,
): void {
  if (matrix === IDENTITY_MATRIX) return;
  ctx.transform(matrix[0], matrix[1], matrix[2], matrix[3], matrix[4], matrix[5]);
}

/** Fits source dimensions inside container bounds under CSS-compatible fit modes. */
export function fitRect(
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number,
  fit: RectFitMode = "contain",
): RectBounds {
  if (sourceWidth <= 0 || sourceHeight <= 0 || targetWidth <= 0 || targetHeight <= 0 || fit === "fill") {
    return { x: 0, y: 0, width: targetWidth, height: targetHeight };
  }
  let scale = 1;
  if (fit === "contain") {
    scale = Math.min(targetWidth / sourceWidth, targetHeight / sourceHeight);
  } else if (fit === "cover") {
    scale = Math.max(targetWidth / sourceWidth, targetHeight / sourceHeight);
  } else if (fit === "scale-down") {
    scale = Math.min(1, targetWidth / sourceWidth, targetHeight / sourceHeight);
  }
  const width = sourceWidth * scale;
  const height = sourceHeight * scale;
  return { x: (targetWidth - width) / 2, y: (targetHeight - height) / 2, width, height };
}

export function rectArea(rect: RectBounds): number {
  return Math.max(0, rect.width) * Math.max(0, rect.height);
}

export function rectsOverlap(left: RectBounds, right: RectBounds): boolean {
  return (
    left.x < right.x + right.width &&
    right.x < left.x + left.width &&
    left.y < right.y + right.height &&
    right.y < left.y + left.height
  );
}

export function unionRects(rects: readonly RectBounds[]): RectBounds | null {
  if (rects.length === 0) return null;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const rect of rects) {
    if (rect.width <= 0 || rect.height <= 0) continue;
    minX = Math.min(minX, rect.x);
    minY = Math.min(minY, rect.y);
    maxX = Math.max(maxX, rect.x + rect.width);
    maxY = Math.max(maxY, rect.y + rect.height);
  }
  if (!Number.isFinite(minX)) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function intersectRects(left: RectBounds, right: RectBounds): RectBounds | null {
  const x = Math.max(left.x, right.x);
  const y = Math.max(left.y, right.y);
  const maxX = Math.min(left.x + left.width, right.x + right.width);
  const maxY = Math.min(left.y + left.height, right.y + right.height);
  if (maxX <= x || maxY <= y) return null;
  return { x, y, width: maxX - x, height: maxY - y };
}

export function expandRect(rect: RectBounds, padding: number): RectBounds {
  return { x: rect.x - padding, y: rect.y - padding, width: rect.width + padding * 2, height: rect.height + padding * 2 };
}

export function clipRectToBounds(rect: RectBounds, width: number, height: number): RectBounds | null {
  return intersectRects(rect, { x: 0, y: 0, width, height });
}

export function computeDirtyRect(
  previous: readonly RectBounds[],
  current: readonly RectBounds[],
  width: number,
  height: number,
  padding = 0,
): RectBounds | null {
  const union = unionRects([...previous, ...current]);
  if (!union) return null;
  return clipRectToBounds(expandRect(union, padding), width, height);
}

export function isFullFrameRect(rect: RectBounds, width: number, height: number): boolean {
  return rect.x <= 0 && rect.y <= 0 && rect.width >= width && rect.height >= height;
}

export function hasPlane3dTransform(t: Plane3dTransform | undefined): boolean {
  if (!t) return false;
  return Boolean(
    (t.rotateX !== undefined && t.rotateX !== 0) ||
      (t.rotateY !== undefined && t.rotateY !== 0) ||
      (t.z !== undefined && t.z !== 0) ||
      (t.scaleZ !== undefined && t.scaleZ !== 1),
  );
}

/** Projects a local 2D surface coordinate `(u, v)` into screen coordinates under a 3D plane transform. */
export function projectPlane3dPoint(
  u: number,
  v: number,
  width: number,
  height: number,
  t: Plane3dTransform,
): { readonly x: number; readonly y: number; readonly z: number } | null {
  const px = t.pivotX ?? width * 0.5;
  const py = t.pivotY ?? height * 0.5;
  let x = (u - px) * (t.scaleX ?? 1);
  let y = (v - py) * (t.scaleY ?? 1);
  let z = 0;

  const rx = ((t.rotateX ?? 0) * Math.PI) / 180;
  const ry = ((t.rotateY ?? 0) * Math.PI) / 180;
  const rz = ((t.rotateZ ?? 0) * Math.PI) / 180;
  if (rx !== 0) {
    const cx = Math.cos(rx);
    const sx = Math.sin(rx);
    const y1 = y * cx - z * sx;
    const z1 = y * sx + z * cx;
    y = y1;
    z = z1;
  }
  if (ry !== 0) {
    const cy = Math.cos(ry);
    const sy = Math.sin(ry);
    const x1 = x * cy + z * sy;
    const z1 = -x * sy + z * cy;
    x = x1;
    z = z1;
  }
  if (rz !== 0) {
    const cz = Math.cos(rz);
    const sz = Math.sin(rz);
    const x1 = x * cz - y * sz;
    const y1 = x * sz + y * cz;
    x = x1;
    y = y1;
  }
  z = (z * (t.scaleZ ?? 1)) + (t.z ?? 0);
  const focal = Math.max(100, t.perspective ?? 1000);
  const denom = focal + z;
  if (denom <= 1) return null;
  const scale = focal / denom;
  return {
    x: px + (t.x ?? 0) + x * scale,
    y: py + (t.y ?? 0) + y * scale,
    z,
  };
}

/** Draws a 2D surface with true 3D perspective rotation/depth using a subdivided affine triangle grid. */
export function drawSurfaceProjected3d(
  ctx: TriangleDrawTarget,
  surface: CanvasDrawSurface,
  t: Plane3dTransform,
  subdivisions = 8,
  sourceWidth = surface.width,
  sourceHeight = surface.height,
): void {
  const w = sourceWidth;
  const h = sourceHeight;
  if (w <= 0 || h <= 0) return;
  const n = Math.max(1, Math.min(16, Math.round(subdivisions)));
  const cols = n + 1;
  const pts: Array<{ readonly x: number; readonly y: number; readonly z: number } | null> = new Array(cols * cols);
  for (let row = 0; row <= n; row += 1) {
    const v = (row / n) * h;
    for (let col = 0; col <= n; col += 1) {
      pts[row * cols + col] = projectPlane3dPoint((col / n) * w, v, w, h, t);
    }
  }
  for (let row = 0; row < n; row += 1) {
    const v0 = (row / n) * h; const v1 = ((row + 1) / n) * h;
    for (let col = 0; col < n; col += 1) {
      const u0 = (col / n) * w; const u1 = ((col + 1) / n) * w;
      const i00 = pts[row * cols + col]!; const i10 = pts[row * cols + col + 1]!;
      const i01 = pts[(row + 1) * cols + col]!; const i11 = pts[(row + 1) * cols + col + 1]!;
      drawAffineTriangle(ctx, surface, u0, v0, u1, v0, u1, v1, i00, i10, i11);
      drawAffineTriangle(ctx, surface, u0, v0, u1, v1, u0, v1, i00, i11, i01);
    }
  }
}

function drawAffineTriangle(
  ctx: TriangleDrawTarget, surface: CanvasDrawSurface,
  u0: number, v0: number, u1: number, v1: number, u2: number, v2: number,
  p0: { x: number; y: number } | null, p1: { x: number; y: number } | null, p2: { x: number; y: number } | null,
): void {
  if (!p0 || !p1 || !p2) return;
  const du1 = u1 - u0; const dv1 = v1 - v0; const du2 = u2 - u0; const dv2 = v2 - v0;
  const det = du1 * dv2 - du2 * dv1;
  if (Math.abs(det) < 1e-6) return;
  const dx1 = p1.x - p0.x; const dy1 = p1.y - p0.y; const dx2 = p2.x - p0.x; const dy2 = p2.y - p0.y;
  const a = (dx1 * dv2 - dx2 * dv1) / det; const b = (dy1 * dv2 - dy2 * dv1) / det;
  const c = (du1 * dx2 - du2 * dx1) / det; const d = (du1 * dy2 - du2 * dy1) / det;
  if (Math.abs(a * d - b * c) < 1e-6) return;
  const e = p0.x - a * u0 - c * v0; const f = p0.y - b * u0 - d * v0;
  const cx = (p0.x + p1.x + p2.x) / 3; const cy = (p0.y + p1.y + p2.y) / 3;
  const expand = (pt: { x: number; y: number }) => {
    const vx = pt.x - cx; const vy = pt.y - cy; const len = Math.hypot(vx, vy) || 1;
    return { x: pt.x + (vx / len) * 0.5, y: pt.y + (vy / len) * 0.5 };
  };
  const e0 = expand(p0); const e1 = expand(p1); const e2 = expand(p2);
  ctx.save(); ctx.beginPath(); ctx.moveTo(e0.x, e0.y); ctx.lineTo(e1.x, e1.y); ctx.lineTo(e2.x, e2.y); ctx.closePath(); ctx.clip();
  ctx.transform(a, b, c, d, e, f); ctx.drawImage(surface, 0, 0); ctx.restore();
}
