import type { CubeTexture } from "./environment/cubeMap.js";
import { sampleEnvMap } from "./environment/reflection.js";
import { createDefaultSH, evaluateSHIrradiance, type SphericalHarmonics3 } from "./environment/sh.js";
import { toneMapAces } from "./materials/pbr.js";
import type { PbrLight, RgbColor } from "./materials/types.js";
import type { Scene3dMaterial, Scene3dTexture } from "./scene-builder.js";
import { calculatePcssShadow, computeSlopeBias, type DepthShadowMap } from "./shadows/soft-shadows.js";
import type { Mat4 } from "./skeleton/types.js";
import { transformPointMat4 } from "./camera-math.js";

export interface SurfaceShadingInput {
  readonly worldPos: readonly [number, number, number];
  readonly normal: readonly [number, number, number];
  readonly uv: readonly [number, number];
  readonly eyePos: readonly [number, number, number];
  readonly light: PbrLight;
  readonly material: Scene3dMaterial;
  readonly ambient?: RgbColor;
  readonly sh?: SphericalHarmonics3;
  readonly environment?: CubeTexture;
  readonly shadowMap?: DepthShadowMap | null;
  readonly lightViewProj?: Mat4 | null;
}

const DEFAULT_SH = createDefaultSH();

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export interface ShadingScratch {
  readonly worldPos: Float64Array;
  readonly normal: Float64Array;
  readonly uv: Float64Array;
  readonly texSample: Float64Array;
  readonly envSample: Float64Array;
  readonly dirVec: [number, number, number];
  readonly shNormal: [number, number, number];
  readonly rgbOut: [number, number, number];
  readonly shadowUv: [number, number];
  readonly outRgba: Uint8ClampedArray;
}

export function createShadingScratch(): ShadingScratch {
  return {
    worldPos: new Float64Array(3),
    normal: new Float64Array(3),
    uv: new Float64Array(2),
    texSample: new Float64Array(4),
    envSample: new Float64Array(3),
    dirVec: [0, 0, 0],
    shNormal: [0, 0, 0],
    rgbOut: [0, 0, 0],
    shadowUv: [0, 0],
    outRgba: new Uint8ClampedArray(4),
  };
}

export interface DirectSurfaceShadingParams {
  readonly wx: number;
  readonly wy: number;
  readonly wz: number;
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly u: number;
  readonly v: number;
  readonly eyePos: readonly [number, number, number];
  readonly light: PbrLight;
  readonly material: Scene3dMaterial;
  readonly ambient?: RgbColor;
  readonly sh?: SphericalHarmonics3;
  readonly environment?: CubeTexture;
  readonly shadowMap?: DepthShadowMap | null;
  readonly lightViewProj?: Mat4 | null;
}

function sampleTextureInto(tex: Scene3dTexture | undefined, u: number, v: number, out: Float64Array): boolean {
  if (!tex || tex.width <= 0 || tex.height <= 0 || tex.data.length < 4) return false;
  const wrappedU = ((u % 1) + 1) % 1;
  const wrappedV = ((v % 1) + 1) % 1;
  const px = Math.min(tex.width - 1, Math.max(0, Math.floor(wrappedU * tex.width)));
  const py = Math.min(tex.height - 1, Math.max(0, Math.floor(wrappedV * tex.height)));
  const idx = (py * tex.width + px) * 4;
  out[0] = (tex.data[idx] ?? 255) / 255;
  out[1] = (tex.data[idx + 1] ?? 255) / 255;
  out[2] = (tex.data[idx + 2] ?? 255) / 255;
  out[3] = (tex.data[idx + 3] ?? 255) / 255;
  return true;
}

function proceduralSkyEnvInto(dx: number, dy: number, dz: number, roughness: number, out: Float64Array): void {
  void dx;
  void dz;
  const t = clamp01(dy * 0.5 + 0.5);
  const upMix = t < 0.5 ? t * 2 : (t - 0.5) * 2;
  const blur = 1 - roughness * 0.55;
  if (t < 0.5) {
    out[0] = (0.1 + (0.28 - 0.1) * upMix) * blur;
    out[1] = (0.09 + (0.34 - 0.09) * upMix) * blur;
    out[2] = (0.08 + (0.42 - 0.08) * upMix) * blur;
  } else {
    out[0] = (0.28 + (0.48 - 0.28) * upMix) * blur;
    out[1] = (0.34 + (0.64 - 0.34) * upMix) * blur;
    out[2] = (0.42 + (0.88 - 0.42) * upMix) * blur;
  }
}

const DEFAULT_SHADING_SCRATCH = createShadingScratch();

/** Evaluates PBR lighting using reusable caller scratch buffers to avoid per-pixel allocations. */
export function shadeSurfacePixelInto(
  input: DirectSurfaceShadingParams,
  scratch: ShadingScratch = DEFAULT_SHADING_SCRATCH,
): Uint8ClampedArray {
  const { wx, wy, wz, eyePos, light, material, environment, shadowMap, lightViewProj } = input;
  const nLen = Math.hypot(input.nx, input.ny, input.nz) || 1;
  let nx = input.nx / nLen;
  let ny = input.ny / nLen;
  let nz = input.nz / nLen;

  const vxRaw = eyePos[0] - wx;
  const vyRaw = eyePos[1] - wy;
  const vzRaw = eyePos[2] - wz;
  const vLen = Math.hypot(vxRaw, vyRaw, vzRaw) || 1;
  const vx = vxRaw / vLen, vy = vyRaw / vLen, vz = vzRaw / vLen;

  if (material.doubleSided && nx * vx + ny * vy + nz * vz < 0) {
    nx = -nx; ny = -ny; nz = -nz;
  }

  const tex = scratch.texSample;
  if (sampleTextureInto(material.normalTexture, input.u, input.v, tex)) {
    const tx = tex[0]! * 2 - 1;
    const ty = tex[1]! * 2 - 1;
    const tz = tex[2]! * 2 - 1;
    const rx = Math.abs(ny) < 0.999 ? 0 : 1;
    const ry = Math.abs(ny) < 0.999 ? 1 : 0;
    const uxRaw = ry * nz;
    const uyRaw = -rx * nz;
    const uzRaw = rx * ny - ry * nx;
    const uLen = Math.hypot(uxRaw, uyRaw, uzRaw) || 1;
    const ux = uxRaw / uLen, uy = uyRaw / uLen, uz = uzRaw / uLen;
    const bx = ny * uz - nz * uy;
    const by = nz * ux - nx * uz;
    const bz = nx * uy - ny * ux;
    const px = ux * tx + bx * ty + nx * tz;
    const py = uy * tx + by * ty + ny * tz;
    const pz = uz * tx + bz * ty + nz * tz;
    const pLen = Math.hypot(px, py, pz) || 1;
    nx = px / pLen;
    ny = py / pLen;
    nz = pz / pLen;
  }

  const lLen = Math.hypot(light.direction[0], light.direction[1], light.direction[2]) || 1;
  const lx = -light.direction[0] / lLen;
  const ly = -light.direction[1] / lLen;
  const lz = -light.direction[2] / lLen;

  const hasBase = sampleTextureInto(material.baseColorTexture, input.u, input.v, tex);
  const baseR = material.baseColor[0] * (hasBase ? tex[0]! : 1);
  const baseG = material.baseColor[1] * (hasBase ? tex[1]! : 1);
  const baseB = material.baseColor[2] * (hasBase ? tex[2]! : 1);
  const baseA = material.baseColor[3] * (hasBase ? tex[3]! : 1);

  const hasMr = sampleTextureInto(material.metallicRoughnessTexture, input.u, input.v, tex);
  const metallic = clamp01(material.metallic * (hasMr ? tex[2]! : 1));
  const roughness = Math.max(0.04, clamp01(material.roughness * (hasMr ? tex[1]! : 1)));
  const transmission = clamp01(material.transmission ?? 0);

  const nDotV = Math.max(0.001, nx * vx + ny * vy + nz * vz);
  const nDotL = Math.max(0, nx * lx + ny * ly + nz * lz);

  let shadowFactor = 1.0;
  if (shadowMap && lightViewProj && nDotL > 0) {
    const lp = transformPointMat4(lightViewProj, wx, wy, wz);
    const su = lp[0] * 0.5 + 0.5;
    const sv = 0.5 - lp[1] * 0.5;
    const sz = lp[2] * 0.5 + 0.5;
    if (su >= 0 && su <= 1 && sv >= 0 && sv <= 1 && sz > 0 && sz < 1) {
      scratch.shNormal[0] = nx; scratch.shNormal[1] = ny; scratch.shNormal[2] = nz;
      scratch.dirVec[0] = lx; scratch.dirVec[1] = ly; scratch.dirVec[2] = lz;
      const bias = computeSlopeBias(scratch.shNormal, scratch.dirVec, 0.004, 0.01);
      scratch.shadowUv[0] = su; scratch.shadowUv[1] = sv;
      shadowFactor = calculatePcssShadow(shadowMap, scratch.shadowUv, sz, { bias, lightRadius: 0.03 });
    }
  }

  const ior = material.ior ?? 1.5;
  const dielectricF0 = ((ior - 1) / (ior + 1)) ** 2;
  const f0R = dielectricF0 + (baseR - dielectricF0) * metallic;
  const f0G = dielectricF0 + (baseG - dielectricF0) * metallic;
  const f0B = dielectricF0 + (baseB - dielectricF0) * metallic;

  let directR = 0, directG = 0, directB = 0;
  if (nDotL > 0) {
    const hxRaw = lx + vx, hyRaw = ly + vy, hzRaw = lz + vz;
    const hLen = Math.hypot(hxRaw, hyRaw, hzRaw) || 1;
    const hx = hxRaw / hLen, hy = hyRaw / hLen, hz = hzRaw / hLen;
    const nDotH = Math.max(0, nx * hx + ny * hy + nz * hz);
    const hDotV = clamp01(hx * vx + hy * vy + hz * vz);

    const alpha = roughness * roughness;
    const a2 = alpha * alpha;
    const denomD = nDotH * nDotH * (a2 - 1) + 1;
    const ndf = a2 / (Math.PI * denomD * denomD);
    const k = ((roughness + 1) * (roughness + 1)) / 8;
    const geom = (nDotV / (nDotV * (1 - k) + k)) * (nDotL / (nDotL * (1 - k) + k));
    const specDenom = Math.max(0.001, 4 * nDotV * nDotL);
    const oneMinusH = 1 - hDotV;
    const oneMinusH2 = oneMinusH * oneMinusH;
    const fresFactor = oneMinusH2 * oneMinusH2 * oneMinusH;
    const frR = f0R + (1 - f0R) * fresFactor;
    const frG = f0G + (1 - f0G) * fresFactor;
    const frB = f0B + (1 - f0B) * fresFactor;
    const specScale = (ndf * geom) / specDenom;

    const diffWeight = (1 - metallic) * (1 - transmission) * (nDotL / Math.PI);
    const rad = light.intensity * shadowFactor;
    directR = (baseR * diffWeight + frR * specScale) * light.color[0] * rad;
    directG = (baseG * diffWeight + frG * specScale) * light.color[1] * rad;
    directB = (baseB * diffWeight + frB * specScale) * light.color[2] * rad;
  }

  scratch.shNormal[0] = nx; scratch.shNormal[1] = ny; scratch.shNormal[2] = nz;
  const shIrr = evaluateSHIrradiance(input.sh ?? DEFAULT_SH, scratch.shNormal);
  const ambBoost = input.ambient ?? [0.22, 0.24, 0.28];
  const ambFactor = (1 - metallic) * (1 - transmission * 0.85);
  const ambR = baseR * ambFactor * (shIrr[0] * 0.25 + ambBoost[0]);
  const ambG = baseG * ambFactor * (shIrr[1] * 0.25 + ambBoost[1]);
  const ambB = baseB * ambFactor * (shIrr[2] * 0.25 + ambBoost[2]);

  const twoNDotV = 2 * (nx * vx + ny * vy + nz * vz);
  scratch.dirVec[0] = twoNDotV * nx - vx;
  scratch.dirVec[1] = twoNDotV * ny - vy;
  scratch.dirVec[2] = twoNDotV * nz - vz;
  if (environment) {
    const sampled = sampleEnvMap(environment, scratch.dirVec, roughness * 4);
    scratch.envSample[0] = sampled[0];
    scratch.envSample[1] = sampled[1];
    scratch.envSample[2] = sampled[2];
  } else {
    proceduralSkyEnvInto(scratch.dirVec[0], scratch.dirVec[1], scratch.dirVec[2], roughness, scratch.envSample);
  }
  const oneMinusV = 1 - nDotV;
  const envF = oneMinusV * oneMinusV * oneMinusV * oneMinusV;
  const envWeight = (metallic * 0.75 + envF * (0.4 + transmission * 0.5)) * (1 - roughness * 0.5);
  const specEnvR = scratch.envSample[0]! * (f0R + (1 - f0R) * envF) * envWeight;
  const specEnvG = scratch.envSample[1]! * (f0G + (1 - f0G) * envF) * envWeight;
  const specEnvB = scratch.envSample[2]! * (f0B + (1 - f0B) * envF) * envWeight;

  const emScale = material.emissiveIntensity ?? 1;
  const em = material.emissive ?? [0, 0, 0];
  scratch.rgbOut[0] = directR + ambR + specEnvR + em[0] * emScale;
  scratch.rgbOut[1] = directG + ambG + specEnvG + em[1] * emScale;
  scratch.rgbOut[2] = directB + ambB + specEnvB + em[2] * emScale;
  const srgb = toneMapAces(scratch.rgbOut);

  const effectiveAlpha = transmission > 0
    ? clamp01(Math.max(0.18, 1 - transmission * (1 - envF) * 0.82))
    : clamp01(baseA);

  scratch.outRgba[0] = Math.round(srgb[0]);
  scratch.outRgba[1] = Math.round(srgb[1]);
  scratch.outRgba[2] = Math.round(srgb[2]);
  scratch.outRgba[3] = Math.round(effectiveAlpha * 255);
  return scratch.outRgba;
}

/** Evaluates Cook-Torrance GGX, PCSS shadow visibility, IBL + SH irradiance and ACES tonemapping. */
export function shadeSurfacePixel(input: SurfaceShadingInput): readonly [number, number, number, number] {
  const rgba = shadeSurfacePixelInto({
    wx: input.worldPos[0],
    wy: input.worldPos[1],
    wz: input.worldPos[2],
    nx: input.normal[0],
    ny: input.normal[1],
    nz: input.normal[2],
    u: input.uv[0],
    v: input.uv[1],
    eyePos: input.eyePos,
    light: input.light,
    material: input.material,
    ambient: input.ambient,
    sh: input.sh,
    environment: input.environment,
    shadowMap: input.shadowMap,
    lightViewProj: input.lightViewProj,
  });
  return [rgba[0]!, rgba[1]!, rgba[2]!, rgba[3]!];
}
