import { createCanvas, type Canvas } from "@napi-rs/canvas";
import { resolveMaterialOverrides } from "./materials.js";
import { resolveLight as makeLight } from "./pbr.js";
import { DEFAULT_MATERIAL, type PBRMaterial, type PbrLight, type RgbColor } from "./materials.js";
import type { Model3dOptions } from "./renderer.js";
import { applySkinning } from "./skeleton.js";
import { computeSkinMatrices, identityMat4, mat4FromTrs, multiplyMat4 } from "./skinning.js";
import type { Mat4 } from "./skeleton.js";
import {
  eulerToQuat,
  lookAtMatrix4,
  normalMatrixFromMat4,
  parseHexColor,
  perspectiveMatrix4,
  fovRadians,
  resolveCameraEye,
  transformNormalMat3,
  transformPointMat4,
} from "./camera-math.js";
import { createMaterial3d, type Scene3dDescriptor, type Scene3dMaterial } from "./scene-builder.js";
import { modelScratch, type Model3dScratch } from "./pbr.js";
import { applySsao, projectVertex, rasterizeTriangles, shadowPass } from "./software-raster.js";

function orthoShadowProj(
  shadowTris: ReadonlyArray<{ readonly positions: readonly [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]] }>,
  fallbackCenter: readonly [number, number, number],
  lightDir: readonly [number, number, number],
): Mat4 {
  let minX = Number.POSITIVE_INFINITY, minY = Number.POSITIVE_INFINITY, minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY, maxY = Number.NEGATIVE_INFINITY, maxZ = Number.NEGATIVE_INFINITY;
  for (const tri of shadowTris) {
    for (const p of tri.positions) {
      if (p[0] < minX) minX = p[0]; if (p[1] < minY) minY = p[1]; if (p[2] < minZ) minZ = p[2];
      if (p[0] > maxX) maxX = p[0]; if (p[1] > maxY) maxY = p[1]; if (p[2] > maxZ) maxZ = p[2];
    }
  }
  const hasBounds = Number.isFinite(minX);
  const center: readonly [number, number, number] = hasBounds
    ? [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5]
    : fallbackCenter;
  const r = hasBounds
    ? Math.max(1.5, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) * 0.6)
    : 6;
  const lLen = Math.hypot(lightDir[0], lightDir[1], lightDir[2]) || 1;
  const dist = r * 2.2;
  const eye = [
    center[0] - (lightDir[0] / lLen) * dist,
    center[1] - (lightDir[1] / lLen) * dist,
    center[2] - (lightDir[2] / lLen) * dist,
  ];
  const view = lookAtMatrix4(eye, center, Math.abs(lightDir[1] / lLen) > 0.9 ? [0, 0, 1] : [0, 1, 0]);
  const n = Math.max(0.1, dist - r * 1.5);
  const f = dist + r * 2;
  const ortho = Float32Array.from([
    1 / r, 0, 0, 0,
    0, 1 / r, 0, 0,
    0, 0, -2 / (f - n), 0,
    0, 0, -(f + n) / (f - n), 1,
  ]);
  return multiplyMat4(ortho, view);
}

function applyOverridesToSceneMaterial(
  mat: Scene3dMaterial,
  matIdx: number | undefined,
  options: Model3dOptions,
): Scene3dMaterial {
  if (!options.materialOverrides?.length) return mat;
  const asPbr: PBRMaterial = {
    name: mat.name,
    baseColorFactor: mat.baseColor,
    metallicFactor: mat.metallic,
    roughnessFactor: mat.roughness,
    emissiveFactor: mat.emissive ?? [0, 0, 0],
    emissiveIntensity: mat.emissiveIntensity,
    transmission: mat.transmission,
    ior: mat.ior,
    doubleSided: mat.doubleSided,
    alphaMode: mat.alphaMode,
  };
  const updated = resolveMaterialOverrides(asPbr, matIdx, options.materialOverrides);
  const bc = updated.baseColorFactor ?? DEFAULT_MATERIAL.baseColorFactor!;
  return {
    ...mat,
    baseColor: [bc[0], bc[1], bc[2], updated.alpha ?? bc[3]],
    metallic: updated.metallicFactor ?? mat.metallic,
    roughness: updated.roughnessFactor ?? mat.roughness,
    emissive: updated.emissiveFactor ?? mat.emissive,
    emissiveIntensity: updated.emissiveIntensity ?? mat.emissiveIntensity,
    transmission: updated.transmission ?? mat.transmission,
    ior: updated.ior ?? mat.ior,
    doubleSided: updated.doubleSided ?? mat.doubleSided,
    alphaMode: updated.alphaMode ?? mat.alphaMode,
  };
}

/** Renders any Scene3dDescriptor deterministically on CPU into an RGBA Canvas. */
export function renderScene3d(
  scene: Scene3dDescriptor,
  frame: number,
  fps: number,
  options: Model3dOptions,
  scratch?: Model3dScratch,
): Canvas {
  const width = Math.max(1, Math.round(options.width));
  const height = Math.max(1, Math.round(options.height));
  const time = fps > 0 ? frame / fps : 0;

  const sceneCam = scene.cameras[0];
  const camCfg = options.camera ?? (sceneCam ? {
    position: [...sceneCam.position],
    target: [...sceneCam.target],
    fov: sceneCam.fov,
    near: sceneCam.near,
    far: sceneCam.far,
  } : undefined);
  const { eye, target, up } = resolveCameraEye(time, camCfg, options.animation);
  const view = options.viewMatrix ? new Float32Array(options.viewMatrix) : lookAtMatrix4(eye, target, up);
  const proj = options.projectionMatrix
    ? new Float32Array(options.projectionMatrix)
    : perspectiveMatrix4(fovRadians(camCfg?.fov), width / height, camCfg?.near ?? 0.1, camCfg?.far ?? 1000);
  const viewProj = multiplyMat4(proj, view);

  const sceneDirLight = scene.lights.find((l) => l.type === "directional");
  const dirOpt = options.lighting?.directional;
  const lightDir: readonly [number, number, number] = dirOpt?.direction && dirOpt.direction.length >= 3
    ? [dirOpt.direction[0]!, dirOpt.direction[1]!, dirOpt.direction[2]!]
    : sceneDirLight?.direction ?? [0.4, -0.8, 0.5];
  const lightColor: RgbColor = dirOpt?.color ? parseHexColor(dirOpt.color) : sceneDirLight?.color ?? [1, 1, 1];
  const lightIntensity = dirOpt?.intensity ?? sceneDirLight?.intensity ?? 1.5;
  const light: PbrLight = makeLight(lightDir, lightColor, lightIntensity);

  const ambient: RgbColor = options.lighting?.ambient?.color
    ? parseHexColor(options.lighting.ambient.color).map((c) => c * (options.lighting?.ambient?.intensity ?? 1)) as unknown as RgbColor
    : scene.ambient ?? [0.22, 0.24, 0.28];

  const skinMatricesCache = new Map<number, Mat4[]>();
  const getSkin = (skinIdx: number | undefined): readonly Mat4[] | null => {
    if (skinIdx === undefined || !scene.skeleton || !scene.skinBindings?.[skinIdx]) return null;
    if (skinMatricesCache.has(skinIdx)) return skinMatricesCache.get(skinIdx)!;
    const clip = scene.skeleton.animClips.find((c) => c.name === (options.skeletal?.clipName ?? scene.selectedClip));
    const map = computeSkinMatrices(scene.skeleton, {
      clip,
      time,
      speed: options.skeletal?.speed ?? 1,
      loop: options.skeletal?.loop ?? true,
    });
    const list = scene.skinBindings[skinIdx]!.joints.map((j) => map.get(j) ?? identityMat4());
    skinMatricesCache.set(skinIdx, list);
    return list;
  };

  const pool = scratch ?? modelScratch();
  const opaqueTris = pool.opaqueTris;
  const blendTris = pool.blendTris;
  const shadowTris = pool.shadowTris;
  opaqueTris.length = 0;
  blendTris.length = 0;
  shadowTris.length = 0;

  const collectNode = (nodeIdx: number, parentMat: Mat4): void => {
    const node = scene.nodes[nodeIdx];
    if (!node) return;
    let local: Mat4;
    if (node.matrix && node.matrix.length === 16) {
      local = new Float32Array(node.matrix);
    } else {
      let rot: readonly [number, number, number, number] = node.rotation ?? [0, 0, 0, 1];
      if (node.spin) rot = eulerToQuat(node.spin[0] * time, node.spin[1] * time, node.spin[2] * time);
      local = mat4FromTrs(node.translation ?? [0, 0, 0], rot, node.scale ?? [1, 1, 1]);
    }
    const world = multiplyMat4(parentMat, local);

    if (node.meshIndex !== undefined) {
      const mesh = scene.meshes[node.meshIndex];
      if (mesh) {
        let positions = mesh.positions;
        let normals = mesh.normals;
        const skin = getSkin(node.skinIndex);
        if (skin && mesh.joints && mesh.weights) {
          const skinned = applySkinning(positions, normals, mesh.joints, mesh.weights, skin, null);
          positions = skinned.vertices;
          normals = skinned.normals ?? normals;
        }
        const rawMat = mesh.materialIndex !== undefined ? scene.materials[mesh.materialIndex] : undefined;
        const mat = applyOverridesToSceneMaterial(rawMat ?? createMaterial3d(), mesh.materialIndex, options);
        const isTransparent = (mat.transmission ?? 0) > 0 || mat.alphaMode === "BLEND";

        const nMat = normalMatrixFromMat4(world);
        for (let i = 0; i < mesh.indices.length; i += 3) {
          const ia = mesh.indices[i]!, ib = mesh.indices[i + 1]!, ic = mesh.indices[i + 2]!;
          const wp0 = transformPointMat4(world, positions[ia * 3]!, positions[ia * 3 + 1]!, positions[ia * 3 + 2]!);
          const wp1 = transformPointMat4(world, positions[ib * 3]!, positions[ib * 3 + 1]!, positions[ib * 3 + 2]!);
          const wp2 = transformPointMat4(world, positions[ic * 3]!, positions[ic * 3 + 1]!, positions[ic * 3 + 2]!);
          const wn0 = transformNormalMat3(nMat, normals[ia * 3]!, normals[ia * 3 + 1]!, normals[ia * 3 + 2]!);
          const wn1 = transformNormalMat3(nMat, normals[ib * 3]!, normals[ib * 3 + 1]!, normals[ib * 3 + 2]!);
          const wn2 = transformNormalMat3(nMat, normals[ic * 3]!, normals[ic * 3 + 1]!, normals[ic * 3 + 2]!);
          const uv0: readonly [number, number] = [mesh.uvs[ia * 2] ?? 0, mesh.uvs[ia * 2 + 1] ?? 0];
          const uv1: readonly [number, number] = [mesh.uvs[ib * 2] ?? 0, mesh.uvs[ib * 2 + 1] ?? 0];
          const uv2: readonly [number, number] = [mesh.uvs[ic * 2] ?? 0, mesh.uvs[ic * 2 + 1] ?? 0];

          const pv0 = projectVertex(wp0, wn0, uv0, viewProj);
          const pv1 = projectVertex(wp1, wn1, uv1, viewProj);
          const pv2 = projectVertex(wp2, wn2, uv2, viewProj);
          const avgDepth = (pv0.clipZ / Math.max(0.05, pv0.clipW) + pv1.clipZ / Math.max(0.05, pv1.clipW) + pv2.clipZ / Math.max(0.05, pv2.clipW)) / 3;

          if (!isTransparent) shadowTris.push({ positions: [wp0, wp1, wp2] });
          const targetList = isTransparent ? blendTris : opaqueTris;
          targetList.push({ v0: pv0, v1: pv1, v2: pv2, material: mat, avgDepth });
        }
      }
    }

    for (const child of node.children ?? []) collectNode(child, world);
  };

  for (const rootIdx of scene.rootNodes) collectNode(rootIdx, identityMat4());

  const castShadows = dirOpt?.castShadows !== false && (sceneDirLight?.castShadows ?? true);
  const autoShadowRes = Math.min(512, Math.max(64, Math.round(Math.min(width, height) * 0.75)));
  const shadowRes = Math.min(512, Math.max(64, dirOpt?.shadowResolution ?? autoShadowRes));
  const lightViewProj = castShadows && shadowTris.length > 0 ? orthoShadowProj(shadowTris, target, lightDir) : null;
  const shadowMap = lightViewProj
    ? shadowPass(shadowTris, shadowRes, lightViewProj, pool.getShadowMap(shadowRes))
    : null;

  const depthBuffer = pool.getDepthBuffer(width * height);
  const colorBuffer = pool.getColorBuffer(width * height * 4);
  if (options.background || scene.background) {
    const bg = parseHexColor(options.background ?? scene.background ?? "#000000");
    const r = Math.round(bg[0] * 255), g = Math.round(bg[1] * 255), b = Math.round(bg[2] * 255);
    for (let i = 0; i < colorBuffer.length; i += 4) {
      colorBuffer[i] = r; colorBuffer[i + 1] = g; colorBuffer[i + 2] = b; colorBuffer[i + 3] = 255;
    }
  }

  const rasterCtx = {
    width,
    height,
    eyePos: eye,
    light,
    ambient,
    environment: options.environment,
    shadowMap,
    lightViewProj,
    shadingScratch: pool.shadingScratch,
  };
  rasterizeTriangles(opaqueTris, rasterCtx, depthBuffer, colorBuffer, true);
  applySsao(colorBuffer, depthBuffer, width, height, camCfg?.near ?? 0.1, camCfg?.far ?? 1000);
  blendTris.sort((a, b) => b.avgDepth - a.avgDepth);
  rasterizeTriangles(blendTris, rasterCtx, depthBuffer, colorBuffer, false);

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(width, height);
  img.data.set(colorBuffer);
  ctx.putImageData(img, 0, 0);
  return canvas;
}
