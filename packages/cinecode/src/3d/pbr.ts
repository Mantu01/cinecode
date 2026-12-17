import { clamp01 } from "../shared/math.js";
import { DEFAULT_MATERIAL, type PBRMaterial, type PbrContext, type PbrLight, type RgbColor } from "./materials.js";
import type { DepthShadowMap } from "./shadows.js";
import { createShadingScratch, type ShadingScratch } from "./software-lighting.js";
import type { SoftwareTriangle } from "./software-raster.js";

type Vec3 = readonly [number, number, number];

function normalize(v: Vec3): Vec3 {
  const length = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function distributionGgx(nDotH: number, roughness: number): number {
  const alphaSquared = roughness * roughness * roughness * roughness;
  const denominator = nDotH * nDotH * (alphaSquared - 1) + 1;
  return alphaSquared / (Math.PI * denominator * denominator);
}

function geometrySchlickGgx(nDotV: number, roughness: number): number {
  const k = ((roughness + 1) * (roughness + 1)) / 8;
  return nDotV / (nDotV * (1 - k) + k);
}

function fresnelSchlick(hDotV: number, f0: Vec3): Vec3 {
  const factor = Math.pow(1 - hDotV, 5);
  return [f0[0] + (1 - f0[0]) * factor, f0[1] + (1 - f0[1]) * factor, f0[2] + (1 - f0[2]) * factor];
}

export function pbrShade(
  normal: Vec3,
  viewDirection: Vec3,
  light: PbrLight,
  material: PBRMaterial = DEFAULT_MATERIAL,
  environmentColor?: RgbColor,
): RgbColor {
  const n = normalize(normal);
  const v = normalize(viewDirection);
  const l = normalize(light.direction);
  const h = normalize([l[0] + v[0], l[1] + v[1], l[2] + v[2]]);

  const base = material.baseColorFactor ?? DEFAULT_MATERIAL.baseColorFactor!;
  const metallic = clamp01(material.metallicFactor ?? DEFAULT_MATERIAL.metallicFactor!);
  const roughness = Math.max(0.04, clamp01(material.roughnessFactor ?? DEFAULT_MATERIAL.roughnessFactor!));
  const emissiveMultiplier = material.emissiveIntensity ?? 1;
  const rawEmissive = material.emissiveFactor ?? [0, 0, 0];
  const emissive: Vec3 = [rawEmissive[0] * emissiveMultiplier, rawEmissive[1] * emissiveMultiplier, rawEmissive[2] * emissiveMultiplier];

  const nDotL = Math.max(0, dot(n, l));
  const nDotV = Math.max(0.001, dot(n, v));
  const nDotH = Math.max(0, dot(n, h));
  const hDotV = Math.max(0.001, dot(h, v));
  if (nDotL <= 0) return toneMapAces([emissive[0], emissive[1], emissive[2]]);

  const dielectricF0 = material.ior !== undefined ? Math.pow((material.ior - 1) / (material.ior + 1), 2) : 0.04;
  const f0: Vec3 = [mix(dielectricF0, base[0], metallic), mix(dielectricF0, base[1], metallic), mix(dielectricF0, base[2], metallic)];
  const fresnel = fresnelSchlick(hDotV, f0);
  const specularScale = (distributionGgx(nDotH, roughness) * geometrySchlickGgx(nDotV, roughness) * geometrySchlickGgx(nDotL, roughness)) / Math.max(0.001, 4 * nDotV * nDotL);
  const diffuseWeight = (1 - metallic) * (1 - clamp01(material.transmission ?? 0)) * (nDotL / Math.PI);
  const lightRgb: Vec3 = [light.color[0] * light.intensity, light.color[1] * light.intensity, light.color[2] * light.intensity];
  const refl = environmentColor ? metallic * 0.6 + 0.05 : 0;
  const envColor = environmentColor ?? [0, 0, 0];

  return toneMapAces([
    (base[0] * diffuseWeight + fresnel[0] * specularScale) * lightRgb[0] + envColor[0] * refl + emissive[0],
    (base[1] * diffuseWeight + fresnel[1] * specularScale) * lightRgb[1] + envColor[1] * refl + emissive[1],
    (base[2] * diffuseWeight + fresnel[2] * specularScale) * lightRgb[2] + envColor[2] * refl + emissive[2],
  ]);
}

export function toneMapAces(linear: RgbColor): RgbColor {
  const mapped = linear.map((channel) => {
    const x = clamp01(channel);
    return clamp01((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)) * 255;
  });
  return [mapped[0]!, mapped[1]!, mapped[2]!];
}

export function pbrShadeContext(normal: Vec3, context: PbrContext): RgbColor {
  const reflection = context.environment.ambientIntensity > 0 && context.environment.specularBoost > 0
    ? context.environment.ambientColor
    : undefined;
  return pbrShade(normal, context.viewDirection, context.light, context.material, reflection);
}

export function computeVertexColors(normals: Float32Array | undefined, vertexCount: number, context: PbrContext): Uint8Array {
  const colors = new Uint8Array(vertexCount * 4);
  const fallbackNormal: Vec3 = [0, 1, 0];
  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    const normal: Vec3 = normals ? [normals[vertex * 3]!, normals[vertex * 3 + 1]!, normals[vertex * 3 + 2]!] : fallbackNormal;
    const [r, g, b] = pbrShadeContext(normal, context);
    colors[vertex * 4] = Math.round(r);
    colors[vertex * 4 + 1] = Math.round(g);
    colors[vertex * 4 + 2] = Math.round(b);
    colors[vertex * 4 + 3] = 255;
  }
  return colors;
}

export function resolveLight(direction: readonly [number, number, number], color: RgbColor, intensity: number): PbrLight {
  return { direction: normalize(direction), color, intensity };
}

export type ShadowWorldTri = {
  readonly positions: readonly [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]];
};

export interface Model3dScratchStats {
  readonly depthBufferReuses: number;
  readonly colorBufferReuses: number;
  readonly shadowMapReuses: number;
}

export interface Model3dScratch {
  readonly opaqueTris: SoftwareTriangle[];
  readonly blendTris: SoftwareTriangle[];
  readonly shadowTris: ShadowWorldTri[];
  readonly shadingScratch: ShadingScratch;
  getDepthBuffer(pixelCount: number): Float32Array;
  getColorBuffer(byteLength: number): Uint8ClampedArray;
  getShadowMap(resolution: number): DepthShadowMap;
  getStats(): Model3dScratchStats;
  dispose(): void;
}

export function modelScratch(): Model3dScratch {
  let depthBacking = new Float32Array(0);
  let colorBacking = new Uint8ClampedArray(0);
  let shadowMap: DepthShadowMap | null = null;
  let depthReuses = 0;
  let colorReuses = 0;
  let shadowReuses = 0;
  const opaqueTris: SoftwareTriangle[] = [];
  const blendTris: SoftwareTriangle[] = [];
  const shadowTris: ShadowWorldTri[] = [];
  const shadingScratch = createShadingScratch();

  return {
    opaqueTris,
    blendTris,
    shadowTris,
    shadingScratch,
    getDepthBuffer(pixelCount) {
      if (depthBacking.length < pixelCount) depthBacking = new Float32Array(pixelCount);
      else depthReuses += 1;
      const view = depthBacking.length === pixelCount ? depthBacking : depthBacking.subarray(0, pixelCount);
      view.fill(1.0);
      return view;
    },
    getColorBuffer(byteLength) {
      if (colorBacking.length !== byteLength) colorBacking = new Uint8ClampedArray(byteLength);
      else {
        colorReuses += 1;
        colorBacking.fill(0);
      }
      return colorBacking;
    },
    getShadowMap(resolution) {
      const needed = resolution * resolution;
      if (!shadowMap || shadowMap.depths.length !== needed) shadowMap = { depths: new Float32Array(needed).fill(1.0), resolution };
      else {
        shadowReuses += 1;
        shadowMap.depths.fill(1.0);
      }
      return shadowMap;
    },
    getStats() {
      return { depthBufferReuses: depthReuses, colorBufferReuses: colorReuses, shadowMapReuses: shadowReuses };
    },
    dispose() {
      depthBacking = new Float32Array(0);
      colorBacking = new Uint8ClampedArray(0);
      shadowMap = null;
      opaqueTris.length = 0;
      blendTris.length = 0;
      shadowTris.length = 0;
    },
  };
}
