import type { Canvas, ImageData } from "@napi-rs/canvas";
import { clamp01 } from "../shared/math.js";

export type RgbaColor = readonly [number, number, number, number];
export type RgbColor = readonly [number, number, number];
export type AlphaMode = "OPAQUE" | "MASK" | "BLEND";

export interface MaterialSlotOverride {
  readonly target?: number | string;
  readonly materialIndex?: number;
  readonly materialName?: string;
  readonly baseColor?: string | RgbaColor;
  readonly roughness?: number;
  readonly metallic?: number;
  readonly emissiveColor?: string | RgbColor;
  readonly emissiveIntensity?: number;
  readonly normalScale?: number;
  readonly alpha?: number;
  readonly alphaMode?: AlphaMode;
  readonly transmission?: number;
  readonly ior?: number;
}

export interface PBRMaterial {
  readonly name?: string;
  readonly baseColorTexture?: Canvas;
  readonly baseColorFactor?: RgbaColor;
  readonly metallicTexture?: Canvas;
  readonly metallicFactor?: number;
  readonly roughnessTexture?: Canvas;
  readonly roughnessFactor?: number;
  readonly normalTexture?: Canvas;
  readonly normalScale?: number;
  readonly emissiveTexture?: Canvas;
  readonly emissiveFactor?: RgbColor;
  readonly emissiveIntensity?: number;
  readonly doubleSided?: boolean;
  readonly alpha?: number;
  readonly alphaMode?: AlphaMode;
  readonly transmission?: number;
  readonly ior?: number;
}

export interface PbrLight {
  readonly direction: readonly [number, number, number];
  readonly color: RgbColor;
  readonly intensity: number;
}

export interface PbrEnvironment {
  readonly ambientColor: RgbColor;
  readonly ambientIntensity: number;
  readonly specularBoost: number;
}

export interface PbrContext {
  readonly material: PBRMaterial;
  readonly light: PbrLight;
  readonly environment: PbrEnvironment;
  readonly viewDirection: readonly [number, number, number];
}

export interface DecodedMetallicRoughness {
  readonly metallic: Float32Array;
  readonly roughness: Float32Array;
  readonly width: number;
  readonly height: number;
}

export interface DecodedNormalMap {
  readonly normals: Float32Array;
  readonly width: number;
  readonly height: number;
}

export const DEFAULT_MATERIAL: PBRMaterial = {
  baseColorFactor: [0.8, 0.8, 0.8, 1],
  metallicFactor: 0,
  roughnessFactor: 0.8,
  emissiveFactor: [0, 0, 0],
  normalScale: 1,
  doubleSided: false,
};

export function decodePbrTexture(imageData: ImageData): DecodedMetallicRoughness {
  const { width, height, data } = imageData;
  const metallic = new Float32Array(width * height);
  const roughness = new Float32Array(width * height);
  for (let i = 0, pixel = 0; i < data.length; i += 4, pixel += 1) {
    metallic[pixel] = data[i]! / 255;
    roughness[pixel] = data[i + 1]! / 255;
  }
  return { metallic, roughness, width, height };
}

export function decodeNormalMap(imageData: ImageData): DecodedNormalMap {
  const { width, height, data } = imageData;
  const normals = new Float32Array(width * height * 3);
  for (let i = 0, pixel = 0; i < data.length; i += 4, pixel += 1) {
    const x = (data[i]! / 255) * 2 - 1;
    const y = (data[i + 1]! / 255) * 2 - 1;
    const z = (data[i + 2]! / 255) * 2 - 1;
    const length = Math.hypot(x, y, z) || 1;
    normals[pixel * 3] = x / length;
    normals[pixel * 3 + 1] = y / length;
    normals[pixel * 3 + 2] = z / length;
  }
  return { normals, width, height };
}

export function decodeCanvasNormals(canvas: Canvas): DecodedNormalMap {
  return decodeNormalMap(canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height));
}

export function decodeCanvasPbr(canvas: Canvas): DecodedMetallicRoughness {
  return decodePbrTexture(canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height));
}

function sampleBilinearFloat(
  data: Float32Array,
  width: number,
  height: number,
  stride: number,
  offset: number,
  u: number,
  v: number,
): number {
  const x = Math.max(0, Math.min(width - 1, u * (width - 1)));
  const y = Math.max(0, Math.min(height - 1, v * (height - 1)));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;
  const top = data[(y0 * width + x0) * stride + offset]! * (1 - fx) + data[(y0 * width + x1) * stride + offset]! * fx;
  const bottom = data[(y1 * width + x0) * stride + offset]! * (1 - fx) + data[(y1 * width + x1) * stride + offset]! * fx;
  return top * (1 - fy) + bottom * fy;
}

export function sampleChannelAt(channel: Float32Array, width: number, height: number, u: number, v: number): number {
  return sampleBilinearFloat(channel, width, height, 1, 0, u, v);
}

export function sampleTextureAt(
  texture: { readonly width: number; readonly height: number },
  channel: Float32Array,
  u: number,
  v: number,
): number {
  return sampleChannelAt(channel, texture.width, texture.height, u, v);
}

export function sampleNormalAt(
  decoded: DecodedNormalMap,
  u: number,
  v: number,
  scale = 1,
): readonly [number, number, number] {
  const x = sampleBilinearFloat(decoded.normals, decoded.width, decoded.height, 3, 0, u, v) * scale;
  const y = sampleBilinearFloat(decoded.normals, decoded.width, decoded.height, 3, 1, u, v) * scale;
  const z = sampleBilinearFloat(decoded.normals, decoded.width, decoded.height, 3, 2, u, v);
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
}

function parseColorToRgba(value: string | RgbaColor | RgbColor | undefined): RgbaColor | undefined {
  if (!value) return undefined;
  if (Array.isArray(value)) {
    if (value.length >= 4) return [value[0]!, value[1]!, value[2]!, value[3]!];
    if (value.length === 3) return [value[0]!, value[1]!, value[2]!, 1];
    return undefined;
  }
  if (typeof value === "string") {
    const hex = value.startsWith("#") ? value.slice(1) : value;
    if (hex.length === 3) {
      return [
        parseInt(hex[0]! + hex[0]!, 16) / 255,
        parseInt(hex[1]! + hex[1]!, 16) / 255,
        parseInt(hex[2]! + hex[2]!, 16) / 255,
        1,
      ];
    }
    if (hex.length >= 6) {
      const a = hex.length >= 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      return [
        parseInt(hex.slice(0, 2), 16) / 255,
        parseInt(hex.slice(2, 4), 16) / 255,
        parseInt(hex.slice(4, 6), 16) / 255,
        a,
      ];
    }
  }
  return undefined;
}

export function matchesMaterialOverride(override: MaterialSlotOverride, index: number | undefined, name: string | undefined): boolean {
  if (override.materialIndex !== undefined && index !== undefined && override.materialIndex === index) return true;
  if (override.target !== undefined) {
    if (typeof override.target === "number" && index !== undefined && override.target === index) return true;
    if (typeof override.target === "string" && name && name.toLowerCase() === override.target.toLowerCase()) return true;
  }
  return override.materialName !== undefined && name !== undefined && name.toLowerCase() === override.materialName.toLowerCase();
}

export function applyMaterialOverride(material: PBRMaterial, override: MaterialSlotOverride): PBRMaterial {
  const baseColor = parseColorToRgba(override.baseColor);
  const emissiveRgba = parseColorToRgba(override.emissiveColor);
  const intensity = override.emissiveIntensity ?? 1;

  let baseColorFactor = material.baseColorFactor;
  if (baseColor) {
    baseColorFactor = [baseColor[0], baseColor[1], baseColor[2], override.alpha ?? baseColor[3]];
  } else if (override.alpha !== undefined && baseColorFactor) {
    baseColorFactor = [baseColorFactor[0], baseColorFactor[1], baseColorFactor[2], override.alpha];
  }

  let emissiveFactor = material.emissiveFactor;
  if (emissiveRgba) {
    emissiveFactor = [emissiveRgba[0] * intensity, emissiveRgba[1] * intensity, emissiveRgba[2] * intensity];
  } else if (override.emissiveIntensity !== undefined && emissiveFactor) {
    emissiveFactor = [
      emissiveFactor[0] * override.emissiveIntensity,
      emissiveFactor[1] * override.emissiveIntensity,
      emissiveFactor[2] * override.emissiveIntensity,
    ];
  }

  return {
    ...material,
    baseColorFactor,
    roughnessFactor: override.roughness !== undefined ? clamp01(override.roughness) : material.roughnessFactor,
    metallicFactor: override.metallic !== undefined ? clamp01(override.metallic) : material.metallicFactor,
    emissiveFactor,
    emissiveIntensity: override.emissiveIntensity ?? material.emissiveIntensity,
    normalScale: override.normalScale ?? material.normalScale,
    alpha: override.alpha ?? material.alpha,
    alphaMode: override.alphaMode ?? material.alphaMode,
    transmission: override.transmission ?? material.transmission,
    ior: override.ior ?? material.ior,
  };
}

export function resolveMaterialOverrides(
  material: PBRMaterial,
  index: number | undefined,
  overrides?: readonly MaterialSlotOverride[],
): PBRMaterial {
  if (!overrides || overrides.length === 0) return material;
  let resolved = material;
  for (const override of overrides) {
    if (matchesMaterialOverride(override, index, material.name)) resolved = applyMaterialOverride(resolved, override);
  }
  return resolved;
}
