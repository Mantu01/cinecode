import { createCanvas } from "@napi-rs/canvas";
import { graphemes } from "../renderer/text/utils.js";
import { clamp01 } from "../shared/math.js";

export type ChamferProfile = "linear" | "round" | "convex" | "concave";

export interface ContourPoint {
  readonly x: number;
  readonly y: number;
}

export interface GlyphRing {
  readonly points: ContourPoint[];
  readonly isHole: boolean;
}

export interface OutlineCommand {
  readonly type: string;
  readonly x?: number;
  readonly y?: number;
  readonly x1?: number;
  readonly y1?: number;
  readonly x2?: number;
  readonly y2?: number;
}

export interface Text3dStyle {
  readonly fontFamily?: string;
  readonly fontSize: number;
  readonly fontWeight?: number | string;
  readonly fontStyle?: string;
  readonly letterSpacing?: number;
}

export interface MeshData {
  readonly vertices: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
  readonly frontFaceIndices: Uint32Array;
  readonly backFaceIndices: Uint32Array;
  readonly sideWallIndices: Uint32Array;
  readonly width: number;
  readonly height: number;
}

export interface ExtrudeOptions {
  readonly depth?: number;
  readonly bevel?: boolean;
  readonly bevelDepth?: number;
  readonly cellSize?: number;
  readonly maxWidth?: number;
}

const meshCache = new Map<string, MeshData>();

interface Grid {
  readonly cols: number;
  readonly rows: number;
  readonly cell: number;
  readonly alpha: Uint8Array;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
}

function rasterize(text: string, style: Text3dStyle, maxWidth: number): Grid {
  const fontSize = Math.max(8, style.fontSize);
  const font = `${style.fontStyle ?? "normal"} ${style.fontWeight ?? 700} ${fontSize}px ${style.fontFamily ?? "sans-serif"}`;
  const measureCtx = createCanvas(8, 8).getContext("2d");
  measureCtx.font = font;
  const spacing = style.letterSpacing ?? 0;
  const totalWidth = Math.max(fontSize, graphemes(text).reduce((sum, ch) => sum + measureCtx.measureText(ch).width + spacing, 0));
  const canvasWidth = Math.max(1, Math.min(maxWidth, Math.ceil(totalWidth + fontSize * 0.4)));
  const canvasHeight = Math.max(1, Math.ceil(fontSize * 1.5));

  const canvas = createCanvas(canvasWidth, canvasHeight);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.font = font;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.fillText(text, canvasWidth / 2, canvasHeight / 2);

  const image = ctx.getImageData(0, 0, canvasWidth, canvasHeight);
  const cell = Math.max(1, Math.round(style.fontSize && fontSize > 80 ? 3 : 2));
  const cols = Math.max(1, Math.floor(canvasWidth / cell));
  const rows = Math.max(1, Math.floor(canvasHeight / cell));
  const alpha = new Uint8Array(cols * rows);
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const x = Math.min(canvasWidth - 1, col * cell + Math.floor(cell / 2));
      const y = Math.min(canvasHeight - 1, row * cell + Math.floor(cell / 2));
      alpha[row * cols + col] = (image.data[(y * canvasWidth + x) * 4 + 3] ?? 0) > 110 ? 1 : 0;
    }
  }
  return { cols, rows, cell, alpha, canvasWidth, canvasHeight };
}

function pushQuad(vertexIndices: readonly number[], order: readonly number[], target: number[], group: number[]): void {
  const [a, b, c, d] = order.map((index) => vertexIndices[index]!);
  if (a === undefined || b === undefined || c === undefined || d === undefined) return;
  target.push(a, b, c, a, c, d);
  group.push(a, b, c, a, c, d);
}

export function extrudeTextGeometry(text: string, style: Text3dStyle, options: ExtrudeOptions = {}): MeshData {
  const depth = Math.max(0.5, options.depth ?? 20);
  const maxWidth = options.maxWidth ?? 2048;
  const key = `${text}|${style.fontFamily ?? ""}|${style.fontSize}|${style.fontWeight ?? ""}|${depth}|${options.bevel ?? false}|${maxWidth}`;
  const cached = meshCache.get(key);
  if (cached) return cached;

  const grid = rasterize(text, style, maxWidth);
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [];
  const indices: number[] = [], frontIndices: number[] = [], backIndices: number[] = [], sideIndices: number[] = [];

  const addVertex = (x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number): number => {
    const index = positions.length / 3;
    positions.push(x, y, z);
    normals.push(nx, ny, nz);
    uvs.push(u, v);
    return index;
  };
  const cellOf = (col: number, row: number): number =>
    col < 0 || row < 0 || col >= grid.cols || row >= grid.rows ? 0 : (grid.alpha[row * grid.cols + col] ?? 0);

  const scaleX = grid.cell;
  const frontZ = -(options.bevel === true ? Math.max(1, options.bevelDepth ?? 2) : 0);

  for (let row = 0; row < grid.rows; row += 1) {
    for (let col = 0; col < grid.cols; col += 1) {
      if (cellOf(col, row) === 0) continue;
      const x0 = col * scaleX, y0 = row * scaleX, x1 = x0 + scaleX, y1 = y0 + scaleX;
      const u0 = col / grid.cols, u1 = (col + 1) / grid.cols, v0 = row / grid.rows, v1 = (row + 1) / grid.rows;
      const front = [addVertex(x0, y0, frontZ, 0, 0, -1, u0, v0), addVertex(x1, y0, frontZ, 0, 0, -1, u1, v0), addVertex(x1, y1, frontZ, 0, 0, -1, u1, v1), addVertex(x0, y1, frontZ, 0, 0, -1, u0, v1)];
      const back = [addVertex(x0, y0, depth, 0, 0, 1, u0, v0), addVertex(x1, y0, depth, 0, 0, 1, u1, v0), addVertex(x1, y1, depth, 0, 0, 1, u1, v1), addVertex(x0, y1, depth, 0, 0, 1, u0, v1)];
      pushQuad(front, [0, 1, 2, 3], indices, frontIndices);
      pushQuad(back, [3, 2, 1, 0], indices, backIndices);

      const walls: readonly [number, number, number, number, number, number, readonly [number, number, number]][] = [
        [col - 1, row, x0, y0, x0, y1, [-1, 0, 0]], [col + 1, row, x1, y0, x1, y1, [1, 0, 0]],
        [col, row - 1, x0, y0, x1, y0, [0, -1, 0]], [col, row + 1, x0, y1, x1, y1, [0, 1, 0]],
      ];
      for (const [nc, nr, ax, ay, bx, by, n] of walls) {
        if (cellOf(nc, nr) !== 0) continue;
        pushQuad([
          addVertex(ax, ay, frontZ, n[0], n[1], n[2], 0, 0),
          addVertex(bx, by, frontZ, n[0], n[1], n[2], 1, 0),
          addVertex(bx, by, depth, n[0], n[1], n[2], 1, 1),
          addVertex(ax, ay, depth, n[0], n[1], n[2], 0, 1),
        ], [0, 1, 2, 3], indices, sideIndices);
      }
    }
  }

  const mesh: MeshData = {
    vertices: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    indices: new Uint32Array(indices),
    frontFaceIndices: new Uint32Array(frontIndices),
    backFaceIndices: new Uint32Array(backIndices),
    sideWallIndices: new Uint32Array(sideIndices),
    width: grid.canvasWidth,
    height: grid.canvasHeight,
  };
  if (meshCache.size >= 64) meshCache.clear();
  meshCache.set(key, mesh);
  return mesh;
}

export function clearText3d(): void {
  meshCache.clear();
}

function sampleQuadraticBezier(p0: ContourPoint, p1: ContourPoint, p2: ContourPoint, steps = 4): ContourPoint[] {
  const result: ContourPoint[] = [];
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps, inv = 1 - t;
    result.push({ x: inv * inv * p0.x + 2 * inv * t * p1.x + t * t * p2.x, y: inv * inv * p0.y + 2 * inv * t * p1.y + t * t * p2.y });
  }
  return result;
}

function sampleCubicBezier(p0: ContourPoint, p1: ContourPoint, p2: ContourPoint, p3: ContourPoint, steps = 5): ContourPoint[] {
  const result: ContourPoint[] = [];
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps, inv = 1 - t;
    result.push({
      x: inv * inv * inv * p0.x + 3 * inv * inv * t * p1.x + 3 * inv * t * t * p2.x + t * t * t * p3.x,
      y: inv * inv * inv * p0.y + 3 * inv * inv * t * p1.y + 3 * inv * t * t * p2.y + t * t * t * p3.y,
    });
  }
  return result;
}

function isClockwise(points: readonly ContourPoint[]): boolean {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const cur = points[i]!, next = points[(i + 1) % points.length]!;
    sum += (next.x - cur.x) * (next.y + cur.y);
  }
  return sum > 0;
}

export function pathCommandsToRings(commands: readonly OutlineCommand[]): GlyphRing[] {
  const rings: GlyphRing[] = [];
  let currentRing: ContourPoint[] = [];
  let currentPoint: ContourPoint = { x: 0, y: 0 };
  for (const cmd of commands) {
    if (cmd.type === "M") {
      if (currentRing.length >= 3) rings.push({ points: currentRing, isHole: isClockwise(currentRing) });
      currentPoint = { x: cmd.x ?? 0, y: cmd.y ?? 0 };
      currentRing = [currentPoint];
    } else if (cmd.type === "L") {
      currentPoint = { x: cmd.x ?? 0, y: cmd.y ?? 0 };
      currentRing.push(currentPoint);
    } else if (cmd.type === "Q") {
      const nextPt = { x: cmd.x ?? 0, y: cmd.y ?? 0 };
      currentRing.push(...sampleQuadraticBezier(currentPoint, { x: cmd.x1 ?? 0, y: cmd.y1 ?? 0 }, nextPt));
      currentPoint = nextPt;
    } else if (cmd.type === "C") {
      const nextPt = { x: cmd.x ?? 0, y: cmd.y ?? 0 };
      currentRing.push(...sampleCubicBezier(currentPoint, { x: cmd.x1 ?? 0, y: cmd.y1 ?? 0 }, { x: cmd.x2 ?? 0, y: cmd.y2 ?? 0 }, nextPt));
      currentPoint = nextPt;
    } else if (cmd.type === "Z") {
      if (currentRing.length >= 3) rings.push({ points: currentRing, isHole: isClockwise(currentRing) });
      currentRing = [];
    }
  }
  if (currentRing.length >= 3) rings.push({ points: currentRing, isHole: isClockwise(currentRing) });
  return rings;
}

export function hbJsonToRings(
  commands: readonly { type: string; values: readonly number[] }[],
  offsetX: number,
  offsetY: number,
  scale: number,
): GlyphRing[] {
  return pathCommandsToRings(commands.map((cmd) => {
    const v = cmd.values;
    if (cmd.type === "M" || cmd.type === "L") return { type: cmd.type, x: offsetX + (v[0] ?? 0) * scale, y: offsetY + (v[1] ?? 0) * scale };
    if (cmd.type === "Q") return { type: "Q", x1: offsetX + (v[0] ?? 0) * scale, y1: offsetY + (v[1] ?? 0) * scale, x: offsetX + (v[2] ?? 0) * scale, y: offsetY + (v[3] ?? 0) * scale };
    if (cmd.type === "C") return { type: "C", x1: offsetX + (v[0] ?? 0) * scale, y1: offsetY + (v[1] ?? 0) * scale, x2: offsetX + (v[2] ?? 0) * scale, y2: offsetY + (v[3] ?? 0) * scale, x: offsetX + (v[4] ?? 0) * scale, y: offsetY + (v[5] ?? 0) * scale };
    return { type: cmd.type };
  }));
}

export function chamferProfileOffset(t: number, profile: ChamferProfile): number {
  const clamped = clamp01(t);
  switch (profile) {
    case "round": return Math.sin(clamped * (Math.PI / 2));
    case "convex": return Math.sqrt(1 - (1 - clamped) * (1 - clamped));
    case "concave": return 1 - Math.cos(clamped * (Math.PI / 2));
    default: return clamped;
  }
}
