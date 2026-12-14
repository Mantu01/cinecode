import earcut from "earcut";
import { existsSync, readFileSync } from "node:fs";
import { createError, ErrorCode } from "../errors/index.js";
import type { MeshGeometry } from "../model-3d/primitives/mesh-builder.js";
import { BUNDLED_FONT_FAMILIES, getBundledFontPath } from "../renderer/text/bundled-fonts.js";
import {
  chamferProfileOffset,
  hbJsonToRings,
  pathCommandsToRings,
  type ChamferProfile,
  type ContourPoint,
  type GlyphRing,
  type OutlineCommand,
} from "./outline-rings.js";

export {
  chamferProfileOffset,
  pathCommandsToRings,
  type ChamferProfile,
  type ContourPoint,
  type GlyphRing,
  type OutlineCommand,
};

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

let hbModulePromise: Promise<typeof import("harfbuzzjs")> | null = null;

function loadHarfBuzz(): Promise<typeof import("harfbuzzjs")> {
  if (!hbModulePromise) {
    hbModulePromise = import("harfbuzzjs");
  }
  return hbModulePromise;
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
