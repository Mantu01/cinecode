import { createCanvas, type Canvas } from "@napi-rs/canvas";
import { sampleBilinearRgba } from "../shared/math.js";

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface WarpCell {
  readonly col: number;
  readonly row: number;
  readonly srcPoints: readonly [Point, Point, Point, Point];
  readonly dstPoints: readonly [Point, Point, Point, Point];
}

export interface WarpGrid {
  readonly cols: number;
  readonly rows: number;
  readonly cells: readonly WarpCell[];
}

export type Homography = readonly number[];

const CORNER_OFFSETS: readonly [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
const IDENTITY_HOMOGRAPHY: Homography = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export function createWarpGrid(cols: number, rows: number, srcWidth: number, srcHeight: number): WarpGrid {
  const point = (col: number, row: number): Point => ({
    x: (col / cols) * srcWidth,
    y: (row / rows) * srcHeight,
  });
  const cells: WarpCell[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      cells.push({
        col,
        row,
        srcPoints: [point(col, row), point(col + 1, row), point(col + 1, row + 1), point(col, row + 1)],
        dstPoints: [point(col, row), point(col + 1, row), point(col + 1, row + 1), point(col, row + 1)],
      });
    }
  }
  return { cols, rows, cells };
}

export function applyWarpDisplacements(
  grid: WarpGrid,
  warpPoints: readonly { col: number; row: number; dx: number; dy: number }[],
): WarpGrid {
  const displacement = new Map<string, Point>();
  for (const warp of warpPoints) {
    displacement.set(`${warp.col},${warp.row}`, { x: warp.dx, y: warp.dy });
  }
  const cells = grid.cells.map((cell) => {
    const dstPoints = CORNER_OFFSETS.map(([dc, dr], index) => {
      const base = cell.srcPoints[index]!;
      const offset = displacement.get(`${cell.col + dc},${cell.row + dr}`);
      return offset ? { x: base.x + offset.x, y: base.y + offset.y } : base;
    }) as [Point, Point, Point, Point];
    return { ...cell, dstPoints };
  });
  return { ...grid, cells };
}

export function computeAnimatedWarp(
  time: number,
  cols: number,
  rows: number,
  srcWidth: number,
  srcHeight: number,
  intensity = 10,
  frequency = 2,
): WarpGrid {
  const grid = createWarpGrid(cols, rows, srcWidth, srcHeight);
  const cells = grid.cells.map((cell) => {
    const dstPoints = CORNER_OFFSETS.map(([dc, dr], index) => {
      const gridCol = cell.col + dc;
      const gridRow = cell.row + dr;
      const base = cell.srcPoints[index]!;
      if (gridCol === 0 || gridRow === 0 || gridCol === cols || gridRow === rows) return base;
      const phase = (gridCol / cols) * Math.PI * 2 + (gridRow / rows) * Math.PI * 2;
      return {
        x: base.x + Math.sin(time * frequency + phase) * intensity,
        y: base.y + Math.cos(time * frequency + phase * 0.5) * intensity,
      };
    }) as [Point, Point, Point, Point];
    return { ...cell, dstPoints };
  });
  return { ...grid, cells };
}

function solveLinearSystem(rows: readonly number[][]): Homography {
  const size = rows.length;
  const augmented = rows.map((row) => [...row]);
  for (let col = 0; col < size; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < size; row += 1) {
      if (Math.abs(augmented[row]![col]!) > Math.abs(augmented[pivot]![col]!)) pivot = row;
    }
    const pivotRow = augmented[pivot]!;
    if (Math.abs(pivotRow[col]!) < 1e-12) return IDENTITY_HOMOGRAPHY;
    augmented[pivot] = augmented[col]!;
    augmented[col] = pivotRow;
    const diagonal = augmented[col]![col]!;
    for (let j = 0; j <= size; j += 1) augmented[col]![j]! /= diagonal;
    for (let row = 0; row < size; row += 1) {
      if (row === col) continue;
      const factor = augmented[row]![col]!;
      if (factor === 0) continue;
      for (let j = 0; j <= size; j += 1) {
        augmented[row]![j]! -= factor * augmented[col]![j]!;
      }
    }
  }
  return [...augmented.map((row) => row[size]!), 1];
}

export function projectiveTransform(srcPts: readonly Point[], dstPts: readonly Point[]): Homography {
  const matrix: number[][] = [];
  for (let i = 0; i < 4; i += 1) {
    const [sx, sy] = [srcPts[i]!.x, srcPts[i]!.y];
    const [dx, dy] = [dstPts[i]!.x, dstPts[i]!.y];
    matrix.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy, dx]);
    matrix.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy, dy]);
  }
  return solveLinearSystem(matrix);
}

export function invertHomography(h: Homography): Homography {
  const [h00, h01, h02, h10, h11, h12, h20, h21, h22] = h;
  const determinant =
    h00! * (h11! * h22! - h12! * h21!) -
    h01! * (h10! * h22! - h12! * h20!) +
    h02! * (h10! * h21! - h11! * h20!);
  if (Math.abs(determinant) < 1e-12) return IDENTITY_HOMOGRAPHY;
  const inv = 1 / determinant;
  return [
    (h11! * h22! - h12! * h21!) * inv,
    (h02! * h21! - h01! * h22!) * inv,
    (h01! * h12! - h02! * h11!) * inv,
    (h12! * h20! - h10! * h22!) * inv,
    (h00! * h22! - h02! * h20!) * inv,
    (h02! * h10! - h00! * h12!) * inv,
    (h10! * h21! - h11! * h20!) * inv,
    (h01! * h20! - h00! * h21!) * inv,
    (h00! * h11! - h01! * h10!) * inv,
  ];
}

export function applyHomography(px: number, py: number, h: Homography): Point {
  const w = h[6]! * px + h[7]! * py + h[8]!;
  const denominator = w === 0 ? 1e-12 : w;
  return {
    x: (h[0]! * px + h[1]! * py + h[2]!) / denominator,
    y: (h[3]! * px + h[4]! * py + h[5]!) / denominator,
  };
}

function warpCell(
  inverse: Homography,
  cell: { dstPoints: readonly { x: number; y: number }[] },
  source: { data: Uint8ClampedArray; width: number; height: number },
  destData: Uint8ClampedArray,
  outWidth: number,
  outHeight: number,
): void {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const point of cell.dstPoints) {
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y);
    maxY = Math.max(maxY, point.y);
  }
  const x0 = Math.max(0, Math.floor(minX));
  const x1 = Math.min(outWidth - 1, Math.ceil(maxX));
  const y0 = Math.max(0, Math.floor(minY));
  const y1 = Math.min(outHeight - 1, Math.ceil(maxY));
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const sourcePoint = applyHomography(x + 0.5, y + 0.5, inverse);
      const [r, g, b, a] = sampleBilinearRgba(source.data, source.width, source.height, sourcePoint.x, sourcePoint.y, false);
      if (r === 0 && g === 0 && b === 0 && a === 0) continue;
      const index = (y * outWidth + x) * 4;
      destData[index] = r;
      destData[index + 1] = g;
      destData[index + 2] = b;
      destData[index + 3] = a;
    }
  }
}

export function applyWarp(sourceCanvas: Canvas, grid: WarpGrid, outWidth: number, outHeight: number): Canvas {
  const srcCtx = sourceCanvas.getContext("2d");
  const source = {
    data: srcCtx.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height).data,
    width: sourceCanvas.width,
    height: sourceCanvas.height,
  };
  const destination = createCanvas(outWidth, outHeight);
  const destCtx = destination.getContext("2d");
  const destImage = destCtx.createImageData(outWidth, outHeight);
  for (const cell of grid.cells) {
    warpCell(projectiveTransform(cell.dstPoints, cell.srcPoints), cell, source, destImage.data, outWidth, outHeight);
  }
  destCtx.putImageData(destImage, 0, 0);
  return destination;
}

export function isIdentityWarp(grid: WarpGrid): boolean {
  return grid.cells.every((cell) =>
    cell.srcPoints.every((point, index) =>
      Math.abs(point.x - cell.dstPoints[index]!.x) < 0.01 && Math.abs(point.y - cell.dstPoints[index]!.y) < 0.01,
    ),
  );
}
