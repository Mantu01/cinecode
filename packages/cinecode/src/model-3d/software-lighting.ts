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

function sampleTexture(tex: Scene3dTexture | undefined, u: number, v: number): readonly [number, number, number, number] | null {
  if (!tex || tex.width <= 0 || tex.height <= 0 || tex.data.length < 4) return null;
  const wrappedU = ((u % 1) + 1) % 1;
  const wrappedV = ((v % 1) + 1) % 1;
  const px = Math.min(tex.width - 1, Math.max(0, Math.floor(wrappedU * tex.width)));
  const py = Math.min(tex.height - 1, Math.max(0, Math.floor(wrappedV * tex.height)));
  const idx = (py * tex.width + px) * 4;
  return [
    (tex.data[idx] ?? 255) / 255,
    (tex.data[idx + 1] ?? 255) / 255,
    (tex.data[idx + 2] ?? 255) / 255,
    (tex.data[idx + 3] ?? 255) / 255,
  ];
}

function proceduralSkyEnv(dir: readonly [number, number, number], roughness: number): RgbColor {
  const t = clamp01(dir[1] * 0.5 + 0.5);
  const horizon: RgbColor = [0.28, 0.34, 0.42];
  const zenith: RgbColor = [0.48, 0.64, 0.88];
  const ground: RgbColor = [0.1, 0.09, 0.08];
  const upMix = t < 0.5 ? t * 2 : (t - 0.5) * 2;
  const src = t < 0.5 ? [ground, horizon] : [horizon, zenith];
  const blur = 1 - roughness * 0.55;
  return [
    (src[0]![0] + (src[1]![0] - src[0]![0]) * upMix) * blur,
    (src[0]![1] + (src[1]![1] - src[0]![1]) * upMix) * blur,
    (src[0]![2] + (src[1]![2] - src[0]![2]) * upMix) * blur,
  ];
}

/** Evaluates Cook-Torrance GGX, PCSS shadow visibility, IBL + SH irradiance and ACES tonemapping. */
export function shadeSurfacePixel(input: SurfaceShadingInput): readonly [number, number, number, number] {
  const { worldPos, eyePos, light, material, environment, shadowMap, lightViewProj } = input;
  const nLen = Math.hypot(input.normal[0], input.normal[1], input.normal[2]) || 1;
  let nx = input.normal[0] / nLen;
  let ny = input.normal[1] / nLen;
  let nz = input.normal[2] / nLen;

  const vxRaw = eyePos[0] - worldPos[0];
  const vyRaw = eyePos[1] - worldPos[1];
  const vzRaw = eyePos[2] - worldPos[2];
  const vLen = Math.hypot(vxRaw, vyRaw, vzRaw) || 1;
  const vx = vxRaw / vLen, vy = vyRaw / vLen, vz = vzRaw / vLen;

  if (material.doubleSided && nx * vx + ny * vy + nz * vz < 0) {
    nx = -nx; ny = -ny; nz = -nz;
  }

  // glTF directional light emits along light.direction; surface-to-light vector is inverted
  const lLen = Math.hypot(light.direction[0], light.direction[1], light.direction[2]) || 1;
  const lx = -light.direction[0] / lLen;
  const ly = -light.direction[1] / lLen;
  const lz = -light.direction[2] / lLen;

  const texBase = sampleTexture(material.baseColorTexture, input.uv[0], input.uv[1]);
  const baseR = material.baseColor[0] * (texBase ? texBase[0] : 1);
  const baseG = material.baseColor[1] * (texBase ? texBase[1] : 1);
  const baseB = material.baseColor[2] * (texBase ? texBase[2] : 1);
  const baseA = material.baseColor[3] * (texBase ? texBase[3] : 1);

  const mrTex = sampleTexture(material.metallicRoughnessTexture, input.uv[0], input.uv[1]);
  const metallic = clamp01(material.metallic * (mrTex ? mrTex[2] : 1));
  const roughness = Math.max(0.04, clamp01(material.roughness * (mrTex ? mrTex[1] : 1)));
  const transmission = clamp01(material.transmission ?? 0);

  const nDotV = Math.max(0.001, nx * vx + ny * vy + nz * vz);
  const nDotL = Math.max(0, nx * lx + ny * ly + nz * lz);

  let shadowFactor = 1.0;
  if (shadowMap && lightViewProj && nDotL > 0) {
    const lp = transformPointMat4(lightViewProj, worldPos[0], worldPos[1], worldPos[2]);
    const su = lp[0] * 0.5 + 0.5;
    const sv = 0.5 - lp[1] * 0.5;
    const sz = lp[2] * 0.5 + 0.5;
    if (su >= 0 && su <= 1 && sv >= 0 && sv <= 1 && sz > 0 && sz < 1) {
      const bias = computeSlopeBias([nx, ny, nz], [lx, ly, lz], 0.004, 0.01);
      shadowFactor = calculatePcssShadow(shadowMap, [su, sv], sz, { bias, lightRadius: 0.03 });
    }
  }

  const ior = material.ior ?? 1.5;
  const dielectricF0 = Math.pow((ior - 1) / (ior + 1), 2);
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
    const fresFactor = Math.pow(1 - hDotV, 5);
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

  // SH ambient irradiance & cubemap / procedural reflection
  const shIrr = evaluateSHIrradiance(input.sh ?? DEFAULT_SH, [nx, ny, nz]);
  const ambBoost = input.ambient ?? [0.22, 0.24, 0.28];
  const ambR = baseR * (1 - metallic) * (1 - transmission * 0.85) * (shIrr[0] * 0.25 + ambBoost[0]);
  const ambG = baseG * (1 - metallic) * (1 - transmission * 0.85) * (shIrr[1] * 0.25 + ambBoost[1]);
  const ambB = baseB * (1 - metallic) * (1 - transmission * 0.85) * (shIrr[2] * 0.25 + ambBoost[2]);

  const twoNDotV = 2 * (nx * vx + ny * vy + nz * vz);
  const reflDir: readonly [number, number, number] = [twoNDotV * nx - vx, twoNDotV * ny - vy, twoNDotV * nz - vz];
  const envColor = environment
    ? sampleEnvMap(environment, reflDir, roughness * 4)
    : proceduralSkyEnv(reflDir, roughness);
  const envF = Math.pow(1 - nDotV, 4);
  const envWeight = (metallic * 0.75 + envF * (0.4 + transmission * 0.5)) * (1 - roughness * 0.5);
  const specEnvR = envColor[0] * (f0R + (1 - f0R) * envF) * envWeight;
  const specEnvG = envColor[1] * (f0G + (1 - f0G) * envF) * envWeight;
  const specEnvB = envColor[2] * (f0B + (1 - f0B) * envF) * envWeight;

  const emScale = material.emissiveIntensity ?? 1;
  const em = material.emissive ?? [0, 0, 0];
  const srgb = toneMapAces([
    directR + ambR + specEnvR + em[0] * emScale,
    directG + ambG + specEnvG + em[1] * emScale,
    directB + ambB + specEnvB + em[2] * emScale,
  ]);

  const effectiveAlpha = transmission > 0
    ? clamp01(Math.max(0.18, 1 - transmission * (1 - envF) * 0.82))
    : clamp01(baseA);

  return [Math.round(srgb[0]), Math.round(srgb[1]), Math.round(srgb[2]), Math.round(effectiveAlpha * 255)];
}
