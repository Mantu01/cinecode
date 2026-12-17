export {
  type Matrix2D,
  IDENTITY_MATRIX,
  type AffineTransformInput,
  type RectBounds,
  resolveTransformPivotPx,
  multiplyMatrices,
  composeTransformMatrix,
  applyMatrixToPoint,
  transformCornersWithMatrix,
  projectBoundsWithMatrix,
  applyMatrixToContext,
} from "../shared/math2d.js";
