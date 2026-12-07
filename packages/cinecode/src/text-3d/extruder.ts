import earcut from "earcut";
import { existsSync, readFileSync } from "node:fs";
import { createError, ErrorCode } from "../errors/index.js";
import type { MeshGeometry } from "../model-3d/primitives/mesh-builder.js";
import { BUNDLED_FONT_FAMILIES, getBundledFontPath } from "../renderer/text/bundled-fonts.js";

export type ChamferProfile = "linear" | "round" | "convex" | "concave";

export interface TextExtrusionOptions {
  readonly depth?: number;
  readonly bevelOffset?: number;
  readonly bevelSegments?: number;
  readonly chamferProfile?: ChamferProfile;
  readonly growth?: number;
  readonly fontPath?: string;
  readonly fontFamily?: string;
  readonly fontSize?: number;
  readonly placeholder?: boolean;
}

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

let hbModulePromise: Promise<typeof import("harfbuzzjs")> | null = null;

function loadHarfBuzz(): Promise<typeof import("harfbuzzjs")> {
  if (!hbModulePromise) {
    hbModulePromise = import("harfbuzzjs");
  }
  return hbModulePromise;
}

function sampleQuadraticBezier(p0: ContourPoint, p1: ContourPoint, p2: ContourPoint, steps = 4): ContourPoint[] {
  const result: ContourPoint[] = [];
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const inv = 1 - t;
    result.push({
      x: inv * inv * p0.x + 2 * inv * t * p1.x + t * t * p2.x,
      y: inv * inv * p0.y + 2 * inv * t * p1.y + t * t * p2.y,
    });
  }
  return result;
}

function sampleCubicBezier(
  p0: ContourPoint,
  p1: ContourPoint,
  p2: ContourPoint,
  p3: ContourPoint,
  steps = 5,
): ContourPoint[] {
  const result: ContourPoint[] = [];
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const inv = 1 - t;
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
    const cur = points[i]!;
    const next = points[(i + 1) % points.length]!;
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
      currentRing.push(
        ...sampleCubicBezier(currentPoint, { x: cmd.x1 ?? 0, y: cmd.y1 ?? 0 }, { x: cmd.x2 ?? 0, y: cmd.y2 ?? 0 }, nextPt),
      );
      currentPoint = nextPt;
    } else if (cmd.type === "Z") {
      if (currentRing.length >= 3) rings.push({ points: currentRing, isHole: isClockwise(currentRing) });
      currentRing = [];
    }
  }

  if (currentRing.length >= 3) rings.push({ points: currentRing, isHole: isClockwise(currentRing) });
  return rings;
}

function hbJsonToRings(
  commands: readonly { type: string; values: readonly number[] }[],
  offsetX: number,
  offsetY: number,
  scale: number,
): GlyphRing[] {
  const mapped: OutlineCommand[] = commands.map((cmd) => {
    const v = cmd.values;
    if (cmd.type === "M" || cmd.type === "L") {
      return { type: cmd.type, x: offsetX + (v[0] ?? 0) * scale, y: offsetY + (v[1] ?? 0) * scale };
    }
    if (cmd.type === "Q") {
      return {
        type: "Q",
        x1: offsetX + (v[0] ?? 0) * scale,
        y1: offsetY + (v[1] ?? 0) * scale,
        x: offsetX + (v[2] ?? 0) * scale,
        y: offsetY + (v[3] ?? 0) * scale,
      };
    }
    if (cmd.type === "C") {
      return {
        type: "C",
        x1: offsetX + (v[0] ?? 0) * scale,
        y1: offsetY + (v[1] ?? 0) * scale,
        x2: offsetX + (v[2] ?? 0) * scale,
        y2: offsetY + (v[3] ?? 0) * scale,
        x: offsetX + (v[4] ?? 0) * scale,
        y: offsetY + (v[5] ?? 0) * scale,
      };
    }
    return { type: cmd.type };
  });
  return pathCommandsToRings(mapped);
}

export function chamferProfileOffset(t: number, profile: ChamferProfile): number {
  const clamped = Math.max(0, Math.min(1, t));
  switch (profile) {
    case "linear":
      return clamped;
    case "round":
      return Math.sin(clamped * (Math.PI / 2));
    case "convex":
      return Math.sqrt(1 - (1 - clamped) * (1 - clamped));
    case "concave":
      return 1 - Math.cos(clamped * (Math.PI / 2));
    default:
      return clamped;
  }
}

function resolveDefaultFontPath(text: string, fontFamily?: string): string | undefined {
  if (fontFamily) {
    const bundled = getBundledFontPath(fontFamily);
    if (bundled) return bundled;
  }
  if (/[\p{Extended_Pictographic}\u200D]/u.test(text)) return getBundledFontPath("Cinecode Emoji");
  if (/\p{Script=Devanagari}/u.test(text)) return getBundledFontPath("Cinecode Sans Devanagari");
  if (/\p{Script=Arabic}/u.test(text)) return getBundledFontPath("Cinecode Sans Arabic");
  return getBundledFontPath("Cinecode Sans");
}

function extrudeGlyphRings(
  rings: readonly GlyphRing[],
  depth: number,
  bevelOffset: number,
  bevelSegments: number,
  profile: ChamferProfile,
  positions: number[],
  normals: number[],
  uvs: number[],
  indices: number[],
): void {
  const flatCoords: number[] = [];
  const holeIndices: number[] = [];

  for (const ring of rings) {
    if (ring.isHole && flatCoords.length > 0) {
      holeIndices.push(flatCoords.length / 2);
    }
    for (const pt of ring.points) {
      flatCoords.push(pt.x, pt.y);
    }
  }

  const triangles = earcut(flatCoords, holeIndices, 2);
  const frontVertexOffset = positions.length / 3;
  for (let i = 0; i < flatCoords.length; i += 2) {
    const x = flatCoords[i]!;
    const y = flatCoords[i + 1]!;
    positions.push(x, y, depth / 2);
    normals.push(0, 0, 1);
    uvs.push(x / 100, y / 100);
  }
  for (let t = 0; t < triangles.length; t += 3) {
    indices.push(
      frontVertexOffset + triangles[t]!,
      frontVertexOffset + triangles[t + 1]!,
      frontVertexOffset + triangles[t + 2]!,
    );
  }

  const backVertexOffset = positions.length / 3;
  for (let i = 0; i < flatCoords.length; i += 2) {
    const x = flatCoords[i]!;
    const y = flatCoords[i + 1]!;
    positions.push(x, y, -depth / 2);
    normals.push(0, 0, -1);
    uvs.push(x / 100, y / 100);
  }
  for (let t = 0; t < triangles.length; t += 3) {
    indices.push(
      backVertexOffset + triangles[t + 2]!,
      backVertexOffset + triangles[t + 1]!,
      backVertexOffset + triangles[t]!,
    );
  }

  for (const ring of rings) {
    const count = ring.points.length;
    for (let i = 0; i < count; i += 1) {
      const p1 = ring.points[i]!;
      const p2 = ring.points[(i + 1) % count]!;
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;

      for (let s = 0; s < bevelSegments; s += 1) {
        const t1 = s / bevelSegments;
        const t2 = (s + 1) / bevelSegments;
        const z1 = depth / 2 - t1 * depth;
        const z2 = depth / 2 - t2 * depth;
        const bo1 = bevelOffset * chamferProfileOffset(t1, profile);
        const bo2 = bevelOffset * chamferProfileOffset(t2, profile);
        const vBase = positions.length / 3;
        positions.push(
          p1.x + nx * bo1, p1.y + ny * bo1, z1,
          p2.x + nx * bo1, p2.y + ny * bo1, z1,
          p1.x + nx * bo2, p1.y + ny * bo2, z2,
          p2.x + nx * bo2, p2.y + ny * bo2, z2,
        );
        normals.push(nx, ny, 0, nx, ny, 0, nx, ny, 0, nx, ny, 0);
        uvs.push(0, t1, 1, t1, 0, t2, 1, t2);
        indices.push(vBase, vBase + 1, vBase + 2, vBase + 1, vBase + 3, vBase + 2);
      }
    }
  }
}

export async function extrudeVectorText(
  text: string,
  options: TextExtrusionOptions = {},
): Promise<MeshGeometry> {
  const depth = Math.max(0.1, (options.depth ?? 20) * (options.growth ?? 1.0));
  const bevelOffset = options.bevelOffset ?? 2;
  const bevelSegments = Math.max(1, Math.round(options.bevelSegments ?? 3));
  const profile = options.chamferProfile ?? "round";
  const fontSize = options.fontSize ?? 72;

  const fontPath = options.fontPath ?? resolveDefaultFontPath(text, options.fontFamily);
  if (!fontPath || !existsSync(fontPath)) {
    if (options.placeholder === true) return createFallbackExtrusion(text, depth);
    if (options.fontPath) {
      throw createError(
        ErrorCode.CC2001,
        { path: options.fontPath },
        { fixHint: "Verify the fontPath exists or omit it to use a bundled Cinecode font." },
      );
    }
    throw createError(
      ErrorCode.CC3011,
      {
        family: options.fontFamily ?? "Cinecode Sans",
        available: "none",
        bundled: BUNDLED_FONT_FAMILIES.join(", "),
      },
      { fixHint: "Pass fontPath or install @cinecode/fonts-core." },
    );
  }

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  try {
    const hb = await loadHarfBuzz();
    const bytes = readFileSync(fontPath);
    const blob = new hb.Blob(bytes);
    const face = new hb.Face(blob, 0);
    const font = new hb.Font(face);
    const buf = new hb.Buffer();
    const upem = face.upem || 1000;
    const scale = fontSize / upem;
    buf.addText(text);
    buf.guessSegmentProperties();
    hb.shape(font, buf);
    const glyphs = buf.getGlyphInfosAndPositions();

    let cursorX = 0;
    let cursorY = 0;
    for (const glyph of glyphs) {
      const gx = cursorX + (glyph.xOffset ?? 0) * scale;
      const gy = cursorY + (glyph.yOffset ?? 0) * scale;
      const json = font.glyphToJson(glyph.codepoint);
      if (json.length > 0) {
        const rings = hbJsonToRings(json, gx, gy, scale);
        if (rings.length > 0) {
          extrudeGlyphRings(rings, depth, bevelOffset, bevelSegments, profile, positions, normals, uvs, indices);
        }
      }
      cursorX += (glyph.xAdvance ?? 0) * scale;
      cursorY += (glyph.yAdvance ?? 0) * scale;
    }
  } catch (error) {
    if (options.placeholder === true) return createFallbackExtrusion(text, depth);
    throw createError(
      ErrorCode.CC3006,
      { family: options.fontFamily ?? fontPath, missing: error instanceof Error ? error.message : String(error) },
      { location: { file: fontPath }, fixHint: "Ensure the font file is a valid TTF/OTF font." },
    );
  }

  if (positions.length === 0 && text.trim().length > 0) {
    if (options.placeholder === true) return createFallbackExtrusion(text, depth);
    throw createError(
      ErrorCode.CC3006,
      { family: options.fontFamily ?? fontPath, missing: text.slice(0, 40) },
      { location: { file: fontPath }, fixHint: "Use a font that contains vector outlines for the requested script." },
    );
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    indices: new Uint32Array(indices),
    tangents: new Float32Array((positions.length * 4) / 3),
  };
}

function createFallbackExtrusion(text: string, depth: number): MeshGeometry {
  const w = Math.max(10, text.length * 15);
  const h = 20;
  const positions = new Float32Array([
    -w, -h, depth / 2, w, -h, depth / 2, w, h, depth / 2, -w, h, depth / 2,
    -w, -h, -depth / 2, w, -h, -depth / 2, w, h, -depth / 2, -w, h, -depth / 2,
  ]);
  const normals = new Float32Array([
    0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1,
    0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1,
  ]);
  const uvs = new Float32Array([
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
  ]);
  const indices = new Uint32Array([
    0, 1, 2, 0, 2, 3,
    6, 5, 4, 7, 6, 4,
  ]);
  const tangents = new Float32Array(8 * 4);
  return { positions, normals, uvs, indices, tangents };
}
