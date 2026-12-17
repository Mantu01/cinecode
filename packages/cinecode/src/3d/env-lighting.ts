import type { Canvas, ImageData } from "@napi-rs/canvas";
import type { CubeFace, CubeTexture } from "./env-maps.js";

export type Vec3 = readonly [number, number, number];
export type RgbColor = readonly [number, number, number];
export type EnvironmentSample = readonly [number, number, number];

export interface EnvironmentOptions {
  readonly rotationX?: number;
  readonly rotationY?: number;
  readonly rotationZ?: number;
  readonly exposure?: number;
  readonly tint?: readonly [number, number, number];
}

export interface SphericalHarmonics3 {
  readonly coefficients: readonly RgbColor[];
}

export type SH9 = SphericalHarmonics3;

const C1 = 0.429043;
const C2 = 0.511664;
const C3 = 0.743125;
const C4 = 0.886227;
const C5 = 0.247708;

export function rotateVectorEuler(v: Vec3, rotX: number, rotY: number, rotZ: number): Vec3 {
  const cosX = Math.cos(rotX), sinX = Math.sin(rotX);
  const cosY = Math.cos(rotY), sinY = Math.sin(rotY);
  const cosZ = Math.cos(rotZ), sinZ = Math.sin(rotZ);
  let [x, y, z] = v;
  const y1 = y * cosX - z * sinX;
  const z1 = y * sinX + z * cosX;
  y = y1;
  z = z1;
  const x2 = x * cosY + z * sinY;
  z = -x * sinY + z * cosY;
  x = x2;
  const x3 = x * cosZ - y * sinZ;
  y = x * sinZ + y * cosZ;
  return [x3, y, z];
}

function selectFace(direction: readonly [number, number, number]): { readonly face: CubeFace; readonly u: number; readonly v: number } {
  const [x, y, z] = direction;
  const absX = Math.abs(x);
  const absY = Math.abs(y);
  const absZ = Math.abs(z);
  if (absX >= absY && absX >= absZ) {
    return x >= 0
      ? { face: "posX", u: (-z / absX + 1) * 0.5, v: (-y / absX + 1) * 0.5 }
      : { face: "negX", u: (z / absX + 1) * 0.5, v: (-y / absX + 1) * 0.5 };
  }
  if (absY >= absZ) {
    return y >= 0
      ? { face: "posY", u: (x / absY + 1) * 0.5, v: (z / absY + 1) * 0.5 }
      : { face: "negY", u: (x / absY + 1) * 0.5, v: (-z / absY + 1) * 0.5 };
  }
  return z >= 0
    ? { face: "posZ", u: (x / absZ + 1) * 0.5, v: (-y / absZ + 1) * 0.5 }
    : { face: "negZ", u: (-x / absZ + 1) * 0.5, v: (-y / absZ + 1) * 0.5 };
}

const faceDataCache = new WeakMap<Canvas, ImageData>();

function faceData(canvas: Canvas): ImageData {
  const cached = faceDataCache.get(canvas);
  if (cached) return cached;
  const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
  faceDataCache.set(canvas, data);
  return data;
}

export function sampleEnvMap(
  cubeTex: CubeTexture,
  direction: readonly [number, number, number],
  mipLevel = 0,
  options?: EnvironmentOptions,
): EnvironmentSample {
  let dir = direction;
  if (options && (options.rotationX || options.rotationY || options.rotationZ)) {
    dir = rotateVectorEuler(direction, -(options.rotationX ?? 0), -(options.rotationY ?? 0), -(options.rotationZ ?? 0));
  }
  const selector = selectFace(dir);
  const face = cubeTex.faces.get(selector.face);
  if (!face) return [0, 0, 0];
  const data = faceData(face);
  const step = Math.max(1, 2 ** Math.round(mipLevel));
  const x = Math.min(face.width - 1, Math.max(0, Math.floor(selector.u * face.width)));
  const y = Math.min(face.height - 1, Math.max(0, Math.floor(selector.v * face.height)));
  let r = 0, g = 0, b = 0, count = 0;
  for (let sy = y; sy < Math.min(face.height, y + step); sy += 1) {
    for (let sx = x; sx < Math.min(face.width, x + step); sx += 1) {
      const index = (sy * face.width + sx) * 4;
      r += data.data[index]!;
      g += data.data[index + 1]!;
      b += data.data[index + 2]!;
      count += 1;
    }
  }
  if (count === 0) return [0, 0, 0];
  const exposureMult = options?.exposure !== undefined ? Math.pow(2, options.exposure) : 1;
  const tint = options?.tint ?? [1, 1, 1];
  return [
    Math.min(1, (r / count / 255) * exposureMult * tint[0]),
    Math.min(1, (g / count / 255) * exposureMult * tint[1]),
    Math.min(1, (b / count / 255) * exposureMult * tint[2]),
  ];
}

export function createDefaultSH(): SphericalHarmonics3 {
  return {
    coefficients: [
      [0.7, 0.75, 0.85], [0.0, 0.1, 0.0], [0.15, 0.2, 0.25],
      [0.0, 0.0, 0.0], [0.0, 0.0, 0.0], [0.0, 0.0, 0.0],
      [0.05, 0.05, 0.05], [0.0, 0.0, 0.0], [0.0, 0.0, 0.0],
    ],
  };
}

export function evaluateSHIrradiance(sh: SphericalHarmonics3, normal: Vec3): RgbColor {
  const [x, y, z] = normal;
  const c = sh.coefficients;
  const c00 = c[0] ?? [0, 0, 0];
  const c1_1 = c[1] ?? [0, 0, 0];
  const c10 = c[2] ?? [0, 0, 0];
  const c11 = c[3] ?? [0, 0, 0];
  const c2_2 = c[4] ?? [0, 0, 0];
  const c2_1 = c[5] ?? [0, 0, 0];
  const c20 = c[6] ?? [0, 0, 0];
  const c21 = c[7] ?? [0, 0, 0];
  const c22 = c[8] ?? [0, 0, 0];
  const result: [number, number, number] = [0, 0, 0];
  for (let ch = 0; ch < 3; ch += 1) {
    result[ch] = Math.max(
      0,
      C1 * c22[ch]! * (x * x - y * y) +
      C3 * c20[ch]! * z * z +
      (C4 * c00[ch]! - C5 * c20[ch]!) +
      2 * C1 * (c2_2[ch]! * x * y + c21[ch]! * x * z + c2_1[ch]! * y * z) +
      2 * C2 * (c11[ch]! * x + c1_1[ch]! * y + c10[ch]! * z),
    );
  }
  return result;
}

export function rotateSH(sh: SphericalHarmonics3, rotX: number, rotY: number, rotZ: number): SphericalHarmonics3 {
  if (rotX === 0 && rotY === 0 && rotZ === 0) return sh;
  const rotatedCoeffs: [number, number, number][] = sh.coefficients.map((c) => [...c]);
  const c1 = [sh.coefficients[1]!, sh.coefficients[2]!, sh.coefficients[3]!];
  for (let ch = 0; ch < 3; ch += 1) {
    const rotated = rotateVectorEuler([c1[2]![ch]!, c1[0]![ch]!, c1[1]![ch]!], rotX, rotY, rotZ);
    rotatedCoeffs[3]![ch] = rotated[0];
    rotatedCoeffs[1]![ch] = rotated[1];
    rotatedCoeffs[2]![ch] = rotated[2];
  }
  return { coefficients: rotatedCoeffs };
}

export function scaleSH(sh: SphericalHarmonics3, exposureEV: number, tint?: RgbColor): SphericalHarmonics3 {
  const multiplier = Math.pow(2, exposureEV);
  const t = tint ?? [1, 1, 1];
  return { coefficients: sh.coefficients.map((c): RgbColor => [c[0] * multiplier * t[0], c[1] * multiplier * t[1], c[2] * multiplier * t[2]]) };
}

export function computeSHFromCubeMap(cubeTex: CubeTexture, sampleSteps = 16): SphericalHarmonics3 {
  const coeffs: [number, number, number][] = Array.from({ length: 9 }, () => [0, 0, 0]);
  let weightSum = 0;
  for (let phiStep = 0; phiStep < sampleSteps; phiStep += 1) {
    const phi = (phiStep / sampleSteps) * Math.PI * 2;
    for (let thetaStep = 0; thetaStep < sampleSteps; thetaStep += 1) {
      const theta = ((thetaStep + 0.5) / sampleSteps) * Math.PI;
      const x = Math.sin(theta) * Math.cos(phi);
      const y = Math.cos(theta);
      const z = Math.sin(theta) * Math.sin(phi);
      const weight = Math.sin(theta);
      weightSum += weight;
      const sample = sampleEnvMap(cubeTex, [x, y, z]);
      const yBasis = [
        0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x,
        1.092548 * x * y, 1.092548 * y * z, 0.315392 * (3 * z * z - 1),
        1.092548 * x * z, 0.546274 * (x * x - y * y),
      ];
      for (let i = 0; i < 9; i += 1) {
        const factor = yBasis[i]! * weight;
        coeffs[i]![0] += sample[0] * factor;
        coeffs[i]![1] += sample[1] * factor;
        coeffs[i]![2] += sample[2] * factor;
      }
    }
  }
  const norm = (4 * Math.PI) / (weightSum || 1);
  return { coefficients: coeffs.map((c): RgbColor => [c[0] * norm, c[1] * norm, c[2] * norm]) };
}

export const evalSH = evaluateSHIrradiance;
export const projectToSH = computeSHFromCubeMap;
export const rotateEuler = rotateVectorEuler;
