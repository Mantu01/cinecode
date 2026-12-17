import type { CubeTexture } from "./env-maps.js";
import type { PbrLight, RgbColor } from "./materials.js";
import type { Scene3dMaterial } from "./scene-builder.js";
import { createDepthShadowMap, POISSON_DISK_32, type DepthShadowMap } from "./shadows.js";
import type { Mat4 } from "./skeleton.js";
import { shadeSurfacePixelInto, type ShadingScratch } from "./software-lighting.js";

export interface SoftwareVertex {
  readonly worldPos: readonly [number, number, number];
  readonly normal: readonly [number, number, number];
  readonly uv: readonly [number, number];
  readonly clipX: number;
  readonly clipY: number;
  readonly clipZ: number;
  readonly clipW: number;
}

export interface SoftwareTriangle {
  readonly v0: SoftwareVertex;
  readonly v1: SoftwareVertex;
  readonly v2: SoftwareVertex;
  readonly material: Scene3dMaterial;
  readonly avgDepth: number;
}

export interface RasterPassContext {
  readonly width: number;
  readonly height: number;
  readonly eyePos: readonly [number, number, number];
  readonly light: PbrLight;
  readonly ambient?: RgbColor;
  readonly environment?: CubeTexture;
  readonly shadowMap?: DepthShadowMap | null;
  readonly lightViewProj?: Mat4 | null;
  readonly shadingScratch?: ShadingScratch;
}

function edgeFn(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return (cx - ax) * (by - ay) - (cy - ay) * (bx - ax);
}

export function projectVertex(
  worldPos: readonly [number, number, number],
  normal: readonly [number, number, number],
  uv: readonly [number, number],
  viewProj: Mat4,
): SoftwareVertex {
  const [x, y, z] = worldPos;
  const clipX = viewProj[0]! * x + viewProj[4]! * y + viewProj[8]! * z + viewProj[12]!;
  const clipY = viewProj[1]! * x + viewProj[5]! * y + viewProj[9]! * z + viewProj[13]!;
  const clipZ = viewProj[2]! * x + viewProj[6]! * y + viewProj[10]! * z + viewProj[14]!;
  const clipW = viewProj[3]! * x + viewProj[7]! * y + viewProj[11]! * z + viewProj[15]!;
  return { worldPos, normal, uv, clipX, clipY, clipZ, clipW };
}

/** Renders shadow depth map from light view-projection matrix. */
export function shadowPass(
  worldTris: ReadonlyArray<{ readonly positions: readonly [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]] }>,
  shadowResolution: number,
  lightViewProj: Mat4,
  targetMap?: DepthShadowMap,
): DepthShadowMap {
  const map = targetMap && targetMap.resolution === shadowResolution
    ? targetMap
    : createDepthShadowMap(shadowResolution);
  const res = map.resolution;
  for (const tri of worldTris) {
    const p0x = tri.positions[0]![0], p0y = tri.positions[0]![1], p0z = tri.positions[0]![2];
    const p1x = tri.positions[1]![0], p1y = tri.positions[1]![1], p1z = tri.positions[1]![2];
    const p2x = tri.positions[2]![0], p2y = tri.positions[2]![1], p2z = tri.positions[2]![2];
    const cw0 = Math.abs(lightViewProj[3]! * p0x + lightViewProj[7]! * p0y + lightViewProj[11]! * p0z + lightViewProj[15]!) > 1e-6
      ? 1 / (lightViewProj[3]! * p0x + lightViewProj[7]! * p0y + lightViewProj[11]! * p0z + lightViewProj[15]!) : 1;
    const sx0 = ((lightViewProj[0]! * p0x + lightViewProj[4]! * p0y + lightViewProj[8]! * p0z + lightViewProj[12]!) * cw0 * 0.5 + 0.5) * res;
    const sy0 = (0.5 - (lightViewProj[1]! * p0x + lightViewProj[5]! * p0y + lightViewProj[9]! * p0z + lightViewProj[13]!) * cw0 * 0.5) * res;
    const dz0 = (lightViewProj[2]! * p0x + lightViewProj[6]! * p0y + lightViewProj[10]! * p0z + lightViewProj[14]!) * cw0 * 0.5 + 0.5;
    const cw1 = Math.abs(lightViewProj[3]! * p1x + lightViewProj[7]! * p1y + lightViewProj[11]! * p1z + lightViewProj[15]!) > 1e-6
      ? 1 / (lightViewProj[3]! * p1x + lightViewProj[7]! * p1y + lightViewProj[11]! * p1z + lightViewProj[15]!) : 1;
    const sx1 = ((lightViewProj[0]! * p1x + lightViewProj[4]! * p1y + lightViewProj[8]! * p1z + lightViewProj[12]!) * cw1 * 0.5 + 0.5) * res;
    const sy1 = (0.5 - (lightViewProj[1]! * p1x + lightViewProj[5]! * p1y + lightViewProj[9]! * p1z + lightViewProj[13]!) * cw1 * 0.5) * res;
    const dz1 = (lightViewProj[2]! * p1x + lightViewProj[6]! * p1y + lightViewProj[10]! * p1z + lightViewProj[14]!) * cw1 * 0.5 + 0.5;
    const cw2 = Math.abs(lightViewProj[3]! * p2x + lightViewProj[7]! * p2y + lightViewProj[11]! * p2z + lightViewProj[15]!) > 1e-6
      ? 1 / (lightViewProj[3]! * p2x + lightViewProj[7]! * p2y + lightViewProj[11]! * p2z + lightViewProj[15]!) : 1;
    const sx2 = ((lightViewProj[0]! * p2x + lightViewProj[4]! * p2y + lightViewProj[8]! * p2z + lightViewProj[12]!) * cw2 * 0.5 + 0.5) * res;
    const sy2 = (0.5 - (lightViewProj[1]! * p2x + lightViewProj[5]! * p2y + lightViewProj[9]! * p2z + lightViewProj[13]!) * cw2 * 0.5) * res;
    const dz2 = (lightViewProj[2]! * p2x + lightViewProj[6]! * p2y + lightViewProj[10]! * p2z + lightViewProj[14]!) * cw2 * 0.5 + 0.5;
    const area = edgeFn(sx0, sy0, sx1, sy1, sx2, sy2);
    if (Math.abs(area) < 1e-4) continue;
    const minX = Math.max(0, Math.floor(Math.min(sx0, sx1, sx2)));
    const maxX = Math.min(res - 1, Math.ceil(Math.max(sx0, sx1, sx2)));
    const minY = Math.max(0, Math.floor(Math.min(sy0, sy1, sy2)));
    const maxY = Math.min(res - 1, Math.ceil(Math.max(sy0, sy1, sy2)));
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const px = x + 0.5, py = y + 0.5;
        let w0 = edgeFn(sx1, sy1, sx2, sy2, px, py);
        let w1 = edgeFn(sx2, sy2, sx0, sy0, px, py);
        let w2 = edgeFn(sx0, sy0, sx1, sy1, px, py);
        if (area < 0) { w0 = -w0; w1 = -w1; w2 = -w2; }
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const absArea = Math.abs(area);
        const depth = (w0 * dz0 + w1 * dz1 + w2 * dz2) / absArea;
        if (depth >= 0 && depth <= 1 && depth < map.depths[y * res + x]!) {
          map.depths[y * res + x] = depth;
        }
      }
    }
  }
  return map;
}

function lerpVertex(a: SoftwareVertex, b: SoftwareVertex, t: number): SoftwareVertex {
  const s = 1 - t;
  return {
    worldPos: [
      a.worldPos[0] * s + b.worldPos[0] * t,
      a.worldPos[1] * s + b.worldPos[1] * t,
      a.worldPos[2] * s + b.worldPos[2] * t,
    ],
    normal: [
      a.normal[0] * s + b.normal[0] * t,
      a.normal[1] * s + b.normal[1] * t,
      a.normal[2] * s + b.normal[2] * t,
    ],
    uv: [a.uv[0] * s + b.uv[0] * t, a.uv[1] * s + b.uv[1] * t],
    clipX: a.clipX * s + b.clipX * t,
    clipY: a.clipY * s + b.clipY * t,
    clipZ: a.clipZ * s + b.clipZ * t,
    clipW: a.clipW * s + b.clipW * t,
  };
}

function clipNearPlane(v0: SoftwareVertex, v1: SoftwareVertex, v2: SoftwareVertex): SoftwareVertex[] {
  const NEAR_W = 1e-4;
  let poly: SoftwareVertex[] = [v0, v1, v2];
  for (const useW of [false, true]) {
    if (poly.length < 3) return [];
    const evalDist = (v: SoftwareVertex) => (useW ? v.clipW - NEAR_W : v.clipW + v.clipZ);
    const out: SoftwareVertex[] = [];
    for (let i = 0; i < poly.length; i += 1) {
      const curr = poly[i]!;
      const prev = poly[(i + poly.length - 1) % poly.length]!;
      const dc = evalDist(curr);
      const dp = evalDist(prev);
      if (dc >= 0) {
        if (dp < 0) out.push(lerpVertex(prev, curr, dp / (dp - dc)));
        out.push(curr);
      } else if (dp >= 0) {
        out.push(lerpVertex(prev, curr, dp / (dp - dc)));
      }
    }
    poly = out;
  }
  return poly;
}

/** Rasterizes opaque or blended triangles using near-plane clipping and perspective-correct barycentric attributes. */
export function rasterizeTriangles(
  triangles: readonly SoftwareTriangle[],
  context: RasterPassContext,
  depthBuffer: Float32Array,
  colorBuffer: Uint8ClampedArray,
  depthWrite: boolean,
): void {
  const { width, height } = context;
  for (const tri of triangles) {
    const clipped = clipNearPlane(tri.v0, tri.v1, tri.v2);
    if (clipped.length < 3) continue;
    const { material } = tri;
    for (let fan = 1; fan < clipped.length - 1; fan += 1) {
      const v0 = clipped[0]!;
      const v1 = clipped[fan]!;
      const v2 = clipped[fan + 1]!;
      const iw0 = 1 / v0.clipW, iw1 = 1 / v1.clipW, iw2 = 1 / v2.clipW;
      const x0 = ((v0.clipX * iw0) * 0.5 + 0.5) * width;
      const y0 = (0.5 - (v0.clipY * iw0) * 0.5) * height;
      const z0 = (v0.clipZ * iw0) * 0.5 + 0.5;
      const x1 = ((v1.clipX * iw1) * 0.5 + 0.5) * width;
      const y1 = (0.5 - (v1.clipY * iw1) * 0.5) * height;
      const z1 = (v1.clipZ * iw1) * 0.5 + 0.5;
      const x2 = ((v2.clipX * iw2) * 0.5 + 0.5) * width;
      const y2 = (0.5 - (v2.clipY * iw2) * 0.5) * height;
      const z2 = (v2.clipZ * iw2) * 0.5 + 0.5;

      const signedArea = edgeFn(x0, y0, x1, y1, x2, y2);
      // In screen space (y down), CCW front-facing triangles have negative signedArea
      if (signedArea > 0 && !material.doubleSided) continue;
      const area = Math.abs(signedArea);
      if (area < 1e-4) continue;
      const flip = signedArea < 0 ? -1 : 1;

      const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
      const maxX = Math.min(width - 1, Math.ceil(Math.max(x0, x1, x2)));
      const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
      const maxY = Math.min(height - 1, Math.ceil(Math.max(y0, y1, y2)));

      for (let py = minY; py <= maxY; py += 1) {
        for (let px = minX; px <= maxX; px += 1) {
          const sx = px + 0.5, sy = py + 0.5;
          const w0 = edgeFn(x1, y1, x2, y2, sx, sy) * flip;
          const w1 = edgeFn(x2, y2, x0, y0, sx, sy) * flip;
          const w2 = edgeFn(x0, y0, x1, y1, sx, sy) * flip;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;

          const b0 = w0 / area, b1 = w1 / area, b2 = w2 / area;
          const depth = b0 * z0 + b1 * z1 + b2 * z2;
          const pIdx = py * width + px;
          if (depth < 0 || depth > 1 || depth >= depthBuffer[pIdx]!) continue;

          const p0 = b0 * iw0, p1 = b1 * iw1, p2 = b2 * iw2;
          const invSum = 1 / Math.max(1e-8, p0 + p1 + p2);
          const c0 = p0 * invSum, c1 = p1 * invSum, c2 = p2 * invSum;

          const wx = c0 * v0.worldPos[0] + c1 * v1.worldPos[0] + c2 * v2.worldPos[0];
          const wy = c0 * v0.worldPos[1] + c1 * v1.worldPos[1] + c2 * v2.worldPos[1];
          const wz = c0 * v0.worldPos[2] + c1 * v1.worldPos[2] + c2 * v2.worldPos[2];
          const nx = c0 * v0.normal[0] + c1 * v1.normal[0] + c2 * v2.normal[0];
          const ny = c0 * v0.normal[1] + c1 * v1.normal[1] + c2 * v2.normal[1];
          const nz = c0 * v0.normal[2] + c1 * v1.normal[2] + c2 * v2.normal[2];
          const uu = c0 * v0.uv[0] + c1 * v1.uv[0] + c2 * v2.uv[0];
          const vv = c0 * v0.uv[1] + c1 * v1.uv[1] + c2 * v2.uv[1];

          const rgba = shadeSurfacePixelInto(
            {
              wx,
              wy,
              wz,
              nx,
              ny,
              nz,
              u: uu,
              v: vv,
              eyePos: context.eyePos,
              light: context.light,
              material,
              ambient: context.ambient,
              environment: context.environment,
              shadowMap: context.shadowMap,
              lightViewProj: context.lightViewProj,
            },
            context.shadingScratch,
          );
          const r = rgba[0]!, g = rgba[1]!, b = rgba[2]!, aByte = rgba[3]!;

          const outIdx = pIdx * 4;
          if (depthWrite && aByte >= 250) {
            depthBuffer[pIdx] = depth;
            colorBuffer[outIdx] = r;
            colorBuffer[outIdx + 1] = g;
            colorBuffer[outIdx + 2] = b;
            colorBuffer[outIdx + 3] = aByte;
          } else {
            const alpha = aByte / 255;
            const invA = 1 - alpha;
            colorBuffer[outIdx] = Math.round(r * alpha + colorBuffer[outIdx]! * invA);
            colorBuffer[outIdx + 1] = Math.round(g * alpha + colorBuffer[outIdx + 1]! * invA);
            colorBuffer[outIdx + 2] = Math.round(b * alpha + colorBuffer[outIdx + 2]! * invA);
            colorBuffer[outIdx + 3] = Math.max(colorBuffer[outIdx + 3]!, aByte);
          }
        }
      }
    }
  }
}

/** Deterministic Poisson-disk screen-space ambient occlusion pass with depth linearization. */
export function applySsao(
  colorBuffer: Uint8ClampedArray,
  depthBuffer: Float32Array,
  width: number,
  height: number,
  near = 0.1,
  far = 1000,
): void {
  const radiusPx = 4;
  const sampleCount = 8;
  const nf = near * far;
  const span = far - near;
  const linearize = (d: number): number => nf / Math.max(1e-6, far - d * span);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x;
      const d = depthBuffer[idx]!;
      if (d >= 0.9999) continue;
      const linD = linearize(d);
      let occ = 0;
      for (let s = 0; s < sampleCount; s += 1) {
        const tap = POISSON_DISK_32[s * 4]!;
        const sx = Math.max(0, Math.min(width - 1, Math.round(x + tap[0] * radiusPx)));
        const sy = Math.max(0, Math.min(height - 1, Math.round(y + tap[1] * radiusPx)));
        const sd = depthBuffer[sy * width + sx]!;
        if (sd >= 0.9999) continue;
        const diff = (linD - linearize(sd)) / Math.max(0.1, linD);
        if (diff > 0.008 && diff < 0.18) occ += 1;
      }
      const ao = 1 - (occ / sampleCount) * 0.42;
      const cIdx = idx * 4;
      colorBuffer[cIdx] = Math.round(colorBuffer[cIdx]! * ao);
      colorBuffer[cIdx + 1] = Math.round(colorBuffer[cIdx + 1]! * ao);
      colorBuffer[cIdx + 2] = Math.round(colorBuffer[cIdx + 2]! * ao);
    }
  }
}
