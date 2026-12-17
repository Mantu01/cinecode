import { createCanvas, type Canvas } from "@napi-rs/canvas";
import { clamp01 } from "../shared/math.js";

export type Vec3 = readonly [number, number, number];
export type Vec2 = readonly [number, number];

export interface DepthBuffer {
  readonly width: number;
  readonly height: number;
  readonly data: Float32Array;
  readonly near: number;
  readonly far: number;
}

export interface PcssConfig {
  readonly lightRadius?: number;
  readonly shadowMapResolution?: number;
  readonly bias?: number;
  readonly slopeScaleBias?: number;
  readonly nearPlane?: number;
  readonly samples?: number;
}

export interface DepthShadowMap {
  readonly depths: Float32Array;
  readonly resolution: number;
}

export type PCSSOptions = PcssConfig;
export type PCSSResult = { blockerDepth: number; blockerCount: number };
export type PoissonDiskSample = Vec2;

export function createDepthBuffer(width: number, height: number, near = 0.1, far = 1000): DepthBuffer {
  return { width, height, data: new Float32Array(width * height).fill(far), near, far };
}

export function linearizeDepth(ndcZ: number, near: number, far: number): number {
  return (2 * near * far) / (far + near - ndcZ * (far - near));
}

export function calculateCoC(depth: number, focusDistance: number, focalLength = 0.05, fStop = 2.8): number {
  if (depth <= 0) return 0;
  const s = Math.max(focalLength + 0.001, focusDistance);
  const numerator = focalLength * focalLength * Math.abs(s - depth);
  const denominator = fStop * (s - focalLength) * depth;
  return denominator > 0 ? numerator / denominator : 0;
}

export function depthToCanvas(buffer: DepthBuffer): Canvas {
  const canvas = createCanvas(buffer.width, buffer.height);
  const ctx = canvas.getContext("2d");
  const imgData = ctx.createImageData(buffer.width, buffer.height);
  const range = Math.max(1e-4, buffer.far - buffer.near);
  for (let i = 0; i < buffer.data.length; i += 1) {
    const byte = Math.round(clamp01((buffer.data[i]! - buffer.near) / range) * 255);
    const idx = i * 4;
    imgData.data[idx] = byte;
    imgData.data[idx + 1] = byte;
    imgData.data[idx + 2] = byte;
    imgData.data[idx + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

export const POISSON_DISK_32: readonly Vec2[] = [
  [-0.613392, 0.617481], [0.170019, -0.040254], [-0.299417, 0.791925], [0.645680, 0.493210],
  [-0.651784, 0.717887], [0.421003, 0.027070], [-0.817194, -0.271096], [-0.705374, -0.668203],
  [0.977050, -0.108615], [0.063326, 0.142369], [0.203528, 0.214331], [-0.667531, 0.326090],
  [-0.098422, -0.295755], [-0.885922, 0.215369], [0.566637, 0.605884], [-0.174411, -0.835928],
  [-0.306005, -0.687483], [0.380908, 0.825828], [0.627958, -0.730302], [0.675575, -0.269168],
  [0.902512, 0.383726], [-0.555526, -0.106052], [-0.480839, -0.457812], [0.123479, -0.666991],
  [0.800539, -0.415668], [0.349694, -0.495755], [-0.073421, -0.606760], [0.468401, -0.175510],
  [-0.297424, -0.134047], [0.036833, -0.872820], [0.441787, 0.407982], [-0.429077, 0.406375],
];

export function createDepthShadowMap(resolution: number): DepthShadowMap {
  return { depths: new Float32Array(resolution * resolution).fill(1.0), resolution };
}

export function sampleDepthShadowMap(map: DepthShadowMap, u: number, v: number): number {
  const res = map.resolution;
  const x = Math.max(0, Math.min(res - 1, Math.floor(u * res)));
  const y = Math.max(0, Math.min(res - 1, Math.floor(v * res)));
  return map.depths[y * res + x] ?? 1.0;
}

export function computeSlopeBias(normal: Vec3, lightDir: Vec3, baseBias = 0.005, slopeScale = 0.01): number {
  const nDotL = Math.max(0.001, normal[0] * lightDir[0] + normal[1] * lightDir[1] + normal[2] * lightDir[2]);
  return baseBias + slopeScale * Math.min(2.0, Math.sqrt(1 - nDotL * nDotL) / nDotL);
}

export function findBlocker(
  map: DepthShadowMap,
  uv: Vec2,
  receiverDepth: number,
  searchRadius: number,
  bias: number,
): { readonly blockerDepth: number; readonly blockerCount: number } {
  let blockerSum = 0;
  let blockerCount = 0;
  for (const offset of POISSON_DISK_32) {
    const depth = sampleDepthShadowMap(map, uv[0] + offset[0] * searchRadius, uv[1] + offset[1] * searchRadius);
    if (depth < receiverDepth - bias) {
      blockerSum += depth;
      blockerCount += 1;
    }
  }
  return { blockerDepth: blockerCount > 0 ? blockerSum / blockerCount : receiverDepth, blockerCount };
}

export function pcfFilter(map: DepthShadowMap, uv: Vec2, receiverDepth: number, filterRadius: number, bias: number): number {
  let shadowSum = 0;
  for (const offset of POISSON_DISK_32) {
    const shadowDepth = sampleDepthShadowMap(map, uv[0] + offset[0] * filterRadius, uv[1] + offset[1] * filterRadius);
    if (receiverDepth - bias <= shadowDepth) shadowSum += 1.0;
  }
  return shadowSum / POISSON_DISK_32.length;
}

export function pcssShadow(map: DepthShadowMap, uv: Vec2, receiverDepth: number, config: PcssConfig = {}): number {
  const lightRadius = config.lightRadius ?? 0.05;
  const nearPlane = config.nearPlane ?? 0.1;
  const bias = config.bias ?? 0.003;
  if (receiverDepth <= 0 || receiverDepth >= 1.0) return 1.0;
  const searchRadius = (lightRadius * (receiverDepth - nearPlane)) / receiverDepth;
  const { blockerDepth, blockerCount } = findBlocker(map, uv, receiverDepth, searchRadius, bias);
  if (blockerCount === 0 || blockerDepth >= receiverDepth) return 1.0;
  const penumbraRatio = (receiverDepth - blockerDepth) / blockerDepth;
  const filterRadius = Math.max(0.001, Math.min(0.1, penumbraRatio * lightRadius * (nearPlane / receiverDepth)));
  return pcfFilter(map, uv, receiverDepth, filterRadius, bias);
}
