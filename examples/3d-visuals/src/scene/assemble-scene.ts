import { createScene3d, type Scene3dDescriptor, type Scene3dTexture } from "cinecode/model-3d";
import { buildDeskArchitectureNodes } from "./build-desk-architecture.ts";
import { buildGamingPcNodes } from "./build-gaming-pc.ts";
import { buildMonitorsAndAudioNodes } from "./build-monitors-audio.ts";
import { buildPeripheralsAndChairNodes } from "./build-peripherals-chair.ts";
import { CAMERA_VIEW_PRESETS, getCameraPreset } from "./cameras.ts";
import { createSceneMaterials } from "./materials.ts";
import { createProceduralTextures } from "./textures.ts";
import type { DeskSceneData, ProceduralTexture, SceneLightSpec, SceneMeshNode, Vec2, Vec3 } from "./types.ts";

let cachedScene: DeskSceneData | null = null;
const cachedDescriptors = new Map<string, Scene3dDescriptor>();

function toScene3dTexture(tex: ProceduralTexture | undefined): Scene3dTexture | undefined {
  if (!tex) return undefined;
  return { width: tex.width, height: tex.height, data: tex.data };
}

function toMetallicRoughnessTexture(tex: ProceduralTexture | undefined): Scene3dTexture | undefined {
  if (!tex) return undefined;
  const packed = new Uint8Array(tex.data.length);
  for (let i = 0; i < tex.data.length; i += 4) {
    packed[i] = 255;
    packed[i + 1] = tex.data[i + 1] ?? 255;
    packed[i + 2] = 255;
    packed[i + 3] = 255;
  }
  return { width: tex.width, height: tex.height, data: packed };
}

function prepareNodeGeometry(
  node: SceneMeshNode,
  uvScale?: Vec2,
  spinCenter?: Vec3,
): SceneMeshNode["geometry"] {
  const src = node.geometry;
  let positions = src.positions;
  if (spinCenter) {
    const shifted = new Float32Array(src.positions.length);
    for (let i = 0; i < src.positions.length; i += 3) {
      shifted[i] = src.positions[i]! - spinCenter[0];
      shifted[i + 1] = src.positions[i + 1]! - spinCenter[1];
      shifted[i + 2] = src.positions[i + 2]! - spinCenter[2];
    }
    positions = shifted;
  }
  let uvs = src.uvs;
  if (uvScale && src.uvs.length >= 2) {
    const scaled = new Float32Array(src.uvs.length);
    for (let i = 0; i < src.uvs.length; i += 2) {
      scaled[i] = src.uvs[i]! * uvScale[0];
      scaled[i + 1] = src.uvs[i + 1]! * uvScale[1];
    }
    uvs = scaled;
  }
  if (positions === src.positions && uvs === src.uvs) return src;
  return { ...src, positions, uvs };
}

export function buildGamingDeskScene3d(viewId = "front-perspective"): Scene3dDescriptor {
  const existing = cachedDescriptors.get(viewId);
  if (existing) return existing;

  const scene = buildGamingDeskScene();
  const builder = createScene3d(`gaming-desk-${viewId}`, {
    background: "#06080f",
    ambient: [0.16, 0.2, 0.28],
  });

  const matIndexById = new Map<string, number>();
  for (const [id, spec] of scene.materials) {
    const baseTex = toScene3dTexture(spec.baseColorTextureId ? scene.textures.get(spec.baseColorTextureId) : undefined);
    const mrTex = toMetallicRoughnessTexture(spec.roughnessTextureId ? scene.textures.get(spec.roughnessTextureId) : undefined);
    const normalTex = toScene3dTexture(spec.normalTextureId ? scene.textures.get(spec.normalTextureId) : undefined);
    const isDisplay = Boolean(spec.emissiveTextureId && spec.baseColorTextureId === spec.emissiveTextureId);
    const bc = spec.baseColorFactor ?? [0.8, 0.8, 0.8, 1];
    const matIdx = builder.addMaterial({
      name: spec.name,
      baseColor: isDisplay ? [1, 1, 1, 1] : [bc[0], bc[1], bc[2], spec.alpha ?? bc[3]],
      metallic: spec.metallicFactor,
      roughness: spec.roughnessFactor,
      emissive: isDisplay ? [0.06, 0.08, 0.12] : spec.emissiveFactor,
      emissiveIntensity: isDisplay ? 1 : (spec.emissiveStrength ?? 1),
      transmission: spec.transmission,
      ior: spec.ior,
      doubleSided: spec.doubleSided,
      alphaMode: spec.alphaMode === "BLEND" || spec.alphaMode === "MASK" ? spec.alphaMode : "OPAQUE",
      baseColorTexture: baseTex,
      metallicRoughnessTexture: mrTex,
      normalTexture: normalTex,
    });
    matIndexById.set(id, matIdx);
  }

  for (const node of scene.nodes) {
    const spec = scene.materials.get(node.materialId);
    const matIdx = matIndexById.get(node.materialId);
    const spinCenter = node.spinAxis && node.spinCenter && node.spinSpeed ? node.spinCenter : undefined;
    const preparedGeo = prepareNodeGeometry(node, spec?.uvScale, spinCenter);
    const meshIdx = builder.addMesh(node.id, preparedGeo, matIdx);
    const spin: readonly [number, number, number] | undefined =
      spinCenter && node.spinAxis && node.spinSpeed
        ? [node.spinAxis[0] * node.spinSpeed, node.spinAxis[1] * node.spinSpeed, node.spinAxis[2] * node.spinSpeed]
        : undefined;
    builder.addNode({
      name: node.name,
      meshIndex: meshIdx,
      ...(spinCenter ? { translation: spinCenter } : {}),
      ...(spin ? { spin } : {}),
    });
  }

  const activePreset = getCameraPreset(viewId);
  const orderedPresets = [activePreset, ...scene.cameras.filter((c) => c.id !== activePreset.id)];
  for (const cam of orderedPresets) {
    builder.addCamera({
      name: cam.id,
      position: cam.position,
      target: cam.target,
      fov: (cam.fovDegrees * Math.PI) / 180,
      near: 0.05,
      far: 45,
    });
  }

  for (const light of scene.lights) {
    builder.addLight({
      name: light.id,
      type: light.kind,
      direction: light.direction,
      position: light.position,
      color: light.color,
      intensity: light.intensity,
      castShadows: light.kind === "directional" && light.id === "key_studio",
    });
  }

  const descriptor = builder.build();
  cachedDescriptors.set(viewId, descriptor);
  return descriptor;
}

function buildSceneLights(): readonly SceneLightSpec[] {
  return [
    {
      id: "key_studio",
      kind: "directional",
      position: [-2.8, 3.8, 2.9],
      direction: [0.58, -0.74, -0.52],
      color: [1.0, 0.97, 0.94],
      intensity: 1.65,
      rgbRole: "studio",
    },
    {
      id: "rim_cool",
      kind: "directional",
      position: [2.6, 2.4, -2.5],
      direction: [-0.62, -0.45, 0.64],
      color: [0.58, 0.78, 1.0],
      intensity: 0.82,
      rgbRole: "studio",
    },
    {
      id: "fill_soft",
      kind: "directional",
      position: [-2.2, 1.6, 1.8],
      direction: [0.68, -0.35, -0.64],
      color: [0.82, 0.85, 1.0],
      intensity: 0.65,
      rgbRole: "studio",
    },
    {
      id: "rgb_pc_interior_purple",
      kind: "point",
      position: [0.68, 1.03, 0.68],
      color: [0.66, 0.33, 0.97],
      intensity: 2.2,
      radius: 0.95,
      rgbRole: "purple",
    },
    {
      id: "rgb_pc_fans_cyan",
      kind: "point",
      position: [0.62, 1.02, 0.82],
      color: [0.13, 0.83, 0.93],
      intensity: 2.1,
      radius: 0.95,
      rgbRole: "cyan",
    },
    {
      id: "rgb_desk_underglow_purple",
      kind: "point",
      position: [-0.35, 0.56, -0.38],
      color: [0.64, 0.3, 0.98],
      intensity: 2.4,
      radius: 1.6,
      rgbRole: "purple",
    },
    {
      id: "rgb_desk_underglow_cyan",
      kind: "point",
      position: [0.78, 0.56, 0.65],
      color: [0.15, 0.78, 0.96],
      intensity: 2.0,
      radius: 1.5,
      rgbRole: "cyan",
    },
    {
      id: "rgb_monitor_wash_blue",
      kind: "point",
      position: [-0.15, 0.96, 0.08],
      color: [0.24, 0.56, 0.98],
      intensity: 1.45,
      radius: 1.35,
      rgbRole: "blue",
    },
  ];
}

export function buildGamingDeskScene(): DeskSceneData {
  if (cachedScene) return cachedScene;

  const nodes: SceneMeshNode[] = [
    ...buildDeskArchitectureNodes(),
    ...buildMonitorsAndAudioNodes(),
    ...buildGamingPcNodes(),
    ...buildPeripheralsAndChairNodes(),
  ];

  const materials = createSceneMaterials();
  const textures = createProceduralTextures();
  const lights = buildSceneLights();

  let vertexCount = 0;
  let triangleCount = 0;
  for (const node of nodes) {
    vertexCount += node.geometry.positions.length / 3;
    triangleCount += node.geometry.indices.length / 3;
  }

  cachedScene = {
    nodes,
    materials,
    textures,
    lights,
    cameras: CAMERA_VIEW_PRESETS,
    stats: {
      nodeCount: nodes.length,
      materialCount: materials.size,
      textureCount: textures.size,
      vertexCount,
      triangleCount,
    },
  };

  return cachedScene;
}
