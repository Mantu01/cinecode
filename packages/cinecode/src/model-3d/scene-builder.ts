import { getAccessorData, type GLTFAPI } from "./gltf-parser.js";
import type { AlphaMode, RgbColor, RgbaColor } from "./materials/types.js";
import { buildSkeletonState, buildSkinBindings } from "./skeleton/parse.js";
import type { SkeletonState, SkinBinding } from "./skeleton/types.js";
import {
  box3d,
  computeFlatNormals,
  cone3d,
  cylinder3d,
  extrude3d,
  plane3d,
  sphere3d,
  torus3d,
  type GeneratedGeometry,
} from "./scene-geometry.js";

export { box3d, computeFlatNormals, cone3d, cylinder3d, extrude3d, plane3d, sphere3d, torus3d, type GeneratedGeometry };

export interface Scene3dTexture {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

export interface Scene3dMaterial {
  readonly name: string;
  readonly baseColor: RgbaColor;
  readonly metallic: number;
  readonly roughness: number;
  readonly emissive?: RgbColor;
  readonly emissiveIntensity?: number;
  readonly transmission?: number;
  readonly ior?: number;
  readonly doubleSided?: boolean;
  readonly alphaMode?: AlphaMode;
  readonly baseColorTexture?: Scene3dTexture;
  readonly metallicRoughnessTexture?: Scene3dTexture;
  readonly normalTexture?: Scene3dTexture;
}

export interface Scene3dMesh {
  readonly name: string;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
  readonly materialIndex?: number;
  readonly joints?: Float32Array;
  readonly weights?: Float32Array;
}

export interface Scene3dNode {
  readonly name: string;
  readonly meshIndex?: number;
  readonly skinIndex?: number;
  readonly translation?: readonly [number, number, number];
  readonly rotation?: readonly [number, number, number, number];
  readonly scale?: readonly [number, number, number];
  readonly matrix?: readonly number[];
  readonly children?: readonly number[];
  readonly spin?: readonly [number, number, number];
}

export interface Scene3dCamera {
  readonly name: string;
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly fov?: number;
  readonly near?: number;
  readonly far?: number;
}

export interface Scene3dLight {
  readonly name: string;
  readonly type: "directional" | "point";
  readonly direction?: readonly [number, number, number];
  readonly position?: readonly [number, number, number];
  readonly color: RgbColor;
  readonly intensity: number;
  readonly castShadows?: boolean;
}

export interface Scene3dDescriptor {
  readonly name: string;
  readonly background?: string;
  readonly ambient?: RgbColor;
  readonly meshes: readonly Scene3dMesh[];
  readonly materials: readonly Scene3dMaterial[];
  readonly nodes: readonly Scene3dNode[];
  readonly rootNodes: readonly number[];
  readonly cameras: readonly Scene3dCamera[];
  readonly lights: readonly Scene3dLight[];
  readonly skeleton?: SkeletonState | null;
  readonly skinBindings?: readonly SkinBinding[];
  readonly selectedClip?: string | null;
}

export function createMaterial3d(options: Partial<Scene3dMaterial> = {}): Scene3dMaterial {
  return {
    name: options.name ?? "material",
    baseColor: options.baseColor ?? [0.8, 0.8, 0.8, 1],
    metallic: options.metallic ?? 0,
    roughness: options.roughness ?? 0.5,
    emissive: options.emissive,
    emissiveIntensity: options.emissiveIntensity,
    transmission: options.transmission,
    ior: options.ior,
    doubleSided: options.doubleSided ?? false,
    alphaMode: options.alphaMode ?? ((options.transmission ?? 0) > 0 ? "BLEND" : "OPAQUE"),
    baseColorTexture: options.baseColorTexture,
    metallicRoughnessTexture: options.metallicRoughnessTexture,
    normalTexture: options.normalTexture,
  };
}

export class Scene3dBuilder {
  private readonly materials: Scene3dMaterial[] = [];
  private readonly meshes: Scene3dMesh[] = [];
  private readonly nodes: Scene3dNode[] = [];
  private readonly rootNodes: number[] = [];
  private readonly cameras: Scene3dCamera[] = [];
  private readonly lights: Scene3dLight[] = [];
  private readonly sceneName: string;
  private background?: string;
  private ambient?: RgbColor;

  constructor(name = "scene", options: { readonly background?: string; readonly ambient?: RgbColor } = {}) {
    this.sceneName = name;
    this.background = options.background;
    this.ambient = options.ambient;
  }

  addMaterial(options: Partial<Scene3dMaterial> = {}): number {
    this.materials.push(createMaterial3d({ ...options, name: options.name ?? `mat-${this.materials.length}` }));
    return this.materials.length - 1;
  }

  addMesh(name: string, geometry: GeneratedGeometry, materialIndex?: number): number {
    this.meshes.push({
      name,
      positions: geometry.positions,
      normals: geometry.normals,
      uvs: geometry.uvs,
      indices: geometry.indices,
      materialIndex,
    });
    return this.meshes.length - 1;
  }

  addNode(node: Omit<Scene3dNode, "name"> & { readonly name?: string }, isRoot = true): number {
    const idx = this.nodes.length;
    this.nodes.push({ ...node, name: node.name ?? `node-${idx}` });
    if (isRoot) this.rootNodes.push(idx);
    return idx;
  }

  addCamera(camera: Partial<Scene3dCamera> = {}): number {
    this.cameras.push({
      name: camera.name ?? `camera-${this.cameras.length}`,
      position: camera.position ?? [0, 0, 5],
      target: camera.target ?? [0, 0, 0],
      fov: camera.fov ?? Math.PI / 4,
      near: camera.near ?? 0.1,
      far: camera.far ?? 1000,
    });
    return this.cameras.length - 1;
  }

  addLight(light: Partial<Scene3dLight> = {}): number {
    this.lights.push({
      name: light.name ?? `light-${this.lights.length}`,
      type: light.type ?? "directional",
      direction: light.direction ?? [0.4, -0.8, 0.5],
      position: light.position,
      color: light.color ?? [1, 1, 1],
      intensity: light.intensity ?? 1.5,
      castShadows: light.castShadows ?? true,
    });
    return this.lights.length - 1;
  }

  build(): Scene3dDescriptor {
    return {
      name: this.sceneName,
      background: this.background,
      ambient: this.ambient,
      meshes: this.meshes,
      materials: this.materials,
      nodes: this.nodes,
      rootNodes: this.rootNodes,
      cameras: this.cameras,
      lights: this.lights,
    };
  }
}

export function createScene3d(name = "scene", options?: { readonly background?: string; readonly ambient?: RgbColor }): Scene3dBuilder {
  return new Scene3dBuilder(name, options);
}

/** Converts parsed GLTFAPI asset data into a unified Scene3dDescriptor for CPU PBR & export. */
export function glbToScene3d(
  api: GLTFAPI,
  name = "glb-scene",
  decodedImages?: ReadonlyMap<number, Scene3dTexture>,
): Scene3dDescriptor {
  const resolveTexture = (ref?: { index: number }): Scene3dTexture | undefined => {
    if (!ref || !decodedImages) return undefined;
    const texture = api.textures[ref.index];
    if (texture?.source === undefined) return undefined;
    return decodedImages.get(texture.source);
  };
  const materials: Scene3dMaterial[] = api.materials.map((m, idx) => {
    const pbr = m.pbrMetallicRoughness;
    const bc = pbr?.baseColorFactor;
    const em = m.emissiveFactor;
    return createMaterial3d({
      name: m.name ?? `material-${idx}`,
      baseColor: bc && bc.length >= 4 ? [bc[0]!, bc[1]!, bc[2]!, bc[3]!] : [0.8, 0.8, 0.8, 1],
      metallic: pbr?.metallicFactor ?? 0,
      roughness: pbr?.roughnessFactor ?? 0.6,
      emissive: em && em.length >= 3 ? [em[0]!, em[1]!, em[2]!] : undefined,
      transmission: m.extensions?.KHR_materials_transmission?.transmissionFactor,
      ior: m.extensions?.KHR_materials_ior?.ior,
      doubleSided: m.doubleSided ?? false,
      alphaMode: m.alphaMode,
      baseColorTexture: resolveTexture(pbr?.baseColorTexture),
      metallicRoughnessTexture: resolveTexture(pbr?.metallicRoughnessTexture),
      normalTexture: resolveTexture(m.normalTexture),
    });
  });

  const meshes: Scene3dMesh[] = [];
  const meshMap = new Map<number, number[]>();

  for (let mIdx = 0; mIdx < api.meshes.length; mIdx += 1) {
    const gltfMesh = api.meshes[mIdx]!;
    const primitiveMeshIndices: number[] = [];
    for (let pIdx = 0; pIdx < gltfMesh.primitives.length; pIdx += 1) {
      const prim = gltfMesh.primitives[pIdx]!;
      const posIdx = prim.attributes.POSITION;
      if (posIdx === undefined) continue;
      const positions = Float32Array.from(getAccessorData(api, posIdx) as unknown as ArrayLike<number>);
      const vertCount = Math.floor(positions.length / 3);
      const rawIndices = prim.indices !== undefined ? getAccessorData(api, prim.indices) : null;
      const indices = rawIndices
        ? Uint32Array.from(rawIndices as unknown as ArrayLike<number>)
        : Uint32Array.from({ length: vertCount }, (_, i) => i);
      const normals = prim.attributes.NORMAL !== undefined
        ? Float32Array.from(getAccessorData(api, prim.attributes.NORMAL) as unknown as ArrayLike<number>)
        : computeFlatNormals(positions, indices);
      const uvs = prim.attributes.TEXCOORD_0 !== undefined
        ? Float32Array.from(getAccessorData(api, prim.attributes.TEXCOORD_0) as unknown as ArrayLike<number>)
        : new Float32Array(vertCount * 2);
      const joints = prim.attributes.JOINTS_0 !== undefined
        ? Float32Array.from(getAccessorData(api, prim.attributes.JOINTS_0) as unknown as ArrayLike<number>)
        : undefined;
      const rawWeights = prim.attributes.WEIGHTS_0 !== undefined ? getAccessorData(api, prim.attributes.WEIGHTS_0) : undefined;
      const weights = rawWeights
        ? rawWeights instanceof Uint8Array
          ? Float32Array.from(rawWeights, (v) => v / 255)
          : rawWeights instanceof Uint16Array
            ? Float32Array.from(rawWeights, (v) => v / 65535)
            : Float32Array.from(rawWeights as unknown as ArrayLike<number>)
        : undefined;
      meshes.push({
        name: gltfMesh.name ?? `mesh-${mIdx}-${pIdx}`,
        positions,
        normals,
        uvs,
        indices,
        materialIndex: prim.material,
        joints,
        weights,
      });
      primitiveMeshIndices.push(meshes.length - 1);
    }
    meshMap.set(mIdx, primitiveMeshIndices);
  }

  const extraNodes: Scene3dNode[] = [];
  const nodes: Scene3dNode[] = api.nodes.map((n, idx) => {
    const mapped = n.mesh !== undefined ? meshMap.get(n.mesh) : undefined;
    const extraChildren: number[] = [];
    if (mapped && mapped.length > 1) {
      for (let k = 1; k < mapped.length; k += 1) {
        extraChildren.push(api.nodes.length + extraNodes.length);
        extraNodes.push({ name: `${n.name ?? `node-${idx}`}-prim-${k}`, meshIndex: mapped[k], skinIndex: n.skin });
      }
    }
    return {
      name: n.name ?? `node-${idx}`,
      meshIndex: mapped?.[0],
      skinIndex: n.skin,
      translation: n.translation && n.translation.length >= 3 ? [n.translation[0]!, n.translation[1]!, n.translation[2]!] : undefined,
      rotation: n.rotation && n.rotation.length >= 4 ? [n.rotation[0]!, n.rotation[1]!, n.rotation[2]!, n.rotation[3]!] : undefined,
      scale: n.scale && n.scale.length >= 3 ? [n.scale[0]!, n.scale[1]!, n.scale[2]!] : undefined,
      matrix: n.matrix,
      children: extraChildren.length > 0 ? [...(n.children ?? []), ...extraChildren] : n.children,
    };
  });
  nodes.push(...extraNodes);

  const activeScene = api.scenes[api.scene] ?? api.scenes[0];
  const skeleton = buildSkeletonState(api, 0);
  const skinBindings = buildSkinBindings(api);
  const cameras: Scene3dCamera[] = (api.cameras ?? []).map((c, idx) => ({
    name: c.name ?? `camera-${idx}`,
    position: [0, 0, 5],
    target: [0, 0, 0],
    fov: c.yfov ?? Math.PI / 4,
    near: c.znear ?? 0.1,
    far: c.zfar ?? 1000,
  }));

  return {
    name,
    meshes,
    materials,
    nodes,
    rootNodes: activeScene?.nodes ?? nodes.map((_, i) => i),
    cameras,
    lights: [{ name: "default-sun", type: "directional", direction: [0.4, -0.8, 0.5], color: [1, 1, 1], intensity: 1.5, castShadows: true }],
    skeleton,
    skinBindings,
    selectedClip: skeleton?.animClips[0]?.name ?? null,
  };
}
