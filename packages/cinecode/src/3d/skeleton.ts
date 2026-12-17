import { getAccessorData } from "./gltf-data.js";
import type { GLTFAPI, GLTFNode } from "./gltf-parser.js";

export type Mat4 = Float32Array;
export type Quat = readonly [number, number, number, number];
export type Vec3 = readonly [number, number, number];
export type BoneTargetType = "translation" | "rotation" | "scale";
export type InterpolationMode = "LINEAR" | "STEP" | "CUBICSPLINE";

export interface Bone {
  readonly name: string;
  readonly index: number;
  readonly parentIndex?: number;
  readonly restMatrix: Mat4;
  readonly baseTranslation: Vec3;
  readonly baseRotation: Quat;
  readonly baseScale: Vec3;
  readonly children: readonly number[];
}

export interface AnimationChannel {
  readonly targetBoneIndex: number;
  readonly targetType: BoneTargetType;
  readonly inputTimes: Float32Array;
  readonly outputValues: Float32Array;
  readonly interpolation: InterpolationMode;
}

export interface AnimationClip {
  readonly name: string;
  readonly duration: number;
  readonly channels: readonly AnimationChannel[];
}

export interface SkeletonState {
  readonly bones: readonly Bone[];
  readonly boneByNode: ReadonlyMap<number, Bone>;
  readonly animClips: readonly AnimationClip[];
  readonly rootBones: readonly number[];
}

export interface SkinBinding {
  readonly joints: readonly number[];
  readonly inverseBindMatrices: readonly Mat4[];
  readonly skeletonRoot?: number;
}

export interface SkinnedVertexData {
  readonly positions: Float32Array;
  readonly normals?: Float32Array;
  readonly boneIndices: Float32Array;
  readonly boneWeights: Float32Array;
}

export interface SkinnedMeshResult {
  readonly vertices: Float32Array;
  readonly normals?: Float32Array;
}

const IDENTITY: Mat4 = Float32Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

function buildParentMap(nodes: readonly GLTFNode[]): Map<number, number> {
  const parents = new Map<number, number>();
  nodes.forEach((node, index) => {
    for (const child of node.children ?? []) parents.set(child, index);
  });
  return parents;
}

function readInverseBind(api: GLTFAPI, accessorIndex: number | undefined, joints: readonly number[]): Mat4[] {
  if (accessorIndex === undefined) return joints.map(() => Float32Array.from(IDENTITY));
  const data = getAccessorData(api, accessorIndex);
  const matrices: Mat4[] = [];
  for (let i = 0; i < joints.length; i += 1) {
    matrices.push(Float32Array.from(data.subarray(i * 16, i * 16 + 16) as unknown as ArrayLike<number>));
  }
  return matrices;
}

export function buildSkinBindings(api: GLTFAPI): SkinBinding[] {
  return api.skins.map((skin) => ({
    joints: skin.joints,
    inverseBindMatrices: readInverseBind(api, skin.inverseBindMatrices, skin.joints),
    skeletonRoot: skin.skeleton,
  }));
}

function toVec3(value: readonly number[] | undefined, fallback: Vec3): Vec3 {
  return value && value.length >= 3 ? [value[0]!, value[1]!, value[2]!] : fallback;
}

function toQuat(value: readonly number[] | undefined): Quat {
  return value && value.length >= 4 ? [value[0]!, value[1]!, value[2]!, value[3]!] : [0, 0, 0, 1];
}

export function parseAnimationClips(api: GLTFAPI): AnimationClip[] {
  return (api.animations ?? []).map((animation, index) => {
    const channels: AnimationChannel[] = [];
    let duration = 0;
    for (const channel of animation.channels) {
      const sampler = animation.samplers[channel.sampler];
      if (!sampler || channel.target.path === "weights") continue;
      const times = Float32Array.from(getAccessorData(api, sampler.input) as unknown as ArrayLike<number>);
      const values = Float32Array.from(getAccessorData(api, sampler.output) as unknown as ArrayLike<number>);
      if (times.length === 0) continue;
      duration = Math.max(duration, times[times.length - 1]!);
      channels.push({
        targetBoneIndex: channel.target.node,
        targetType: channel.target.path as BoneTargetType,
        inputTimes: times,
        outputValues: values,
        interpolation: (sampler.interpolation ?? "LINEAR") as InterpolationMode,
      });
    }
    return { name: animation.name ?? `animation-${index}`, duration, channels };
  });
}

export function buildSkeletonState(api: GLTFAPI, skinIndex = 0): SkeletonState | null {
  const skin = api.skins[skinIndex];
  if (!skin) return null;
  const parents = buildParentMap(api.nodes);
  const bindings = readInverseBind(api, skin.inverseBindMatrices, skin.joints);
  const bones: Bone[] = skin.joints.map((nodeIndex, jointIndex) => {
    const node = api.nodes[nodeIndex];
    return {
      name: node?.name ?? `joint-${jointIndex}`,
      index: nodeIndex,
      parentIndex: parents.get(nodeIndex),
      restMatrix: bindings[jointIndex] ?? Float32Array.from(IDENTITY),
      baseTranslation: toVec3(node?.translation, [0, 0, 0]),
      baseRotation: toQuat(node?.rotation),
      baseScale: toVec3(node?.scale, [1, 1, 1]),
      children: node?.children ?? [],
    };
  });
  const boneByNode = new Map<number, Bone>();
  for (const bone of bones) boneByNode.set(bone.index, bone);
  const rootBones = bones.filter((bone) => bone.parentIndex === undefined || !boneByNode.has(bone.parentIndex)).map((bone) => bone.index);
  return { bones, boneByNode, animClips: parseAnimationClips(api), rootBones };
}

function transformPosition(matrix: Mat4, x: number, y: number, z: number): [number, number, number] {
  return [
    matrix[0]! * x + matrix[4]! * y + matrix[8]! * z + matrix[12]!,
    matrix[1]! * x + matrix[5]! * y + matrix[9]! * z + matrix[13]!,
    matrix[2]! * x + matrix[6]! * y + matrix[10]! * z + matrix[14]!,
  ];
}

function transformNormal(matrix: Mat4, x: number, y: number, z: number): [number, number, number] {
  const nx = matrix[0]! * x + matrix[4]! * y + matrix[8]! * z;
  const ny = matrix[1]! * x + matrix[5]! * y + matrix[9]! * z;
  const nz = matrix[2]! * x + matrix[6]! * y + matrix[10]! * z;
  const length = Math.hypot(nx, ny, nz);
  return length === 0 ? [0, 0, 0] : [nx / length, ny / length, nz / length];
}

export function applySkinning(
  vertices: Float32Array,
  normals: Float32Array | undefined,
  boneIndices: Float32Array,
  boneWeights: Float32Array,
  boneMatrices: readonly Mat4[],
  indexBuffer?: Uint16Array | Uint32Array | null,
): SkinnedMeshResult {
  const vertexCount = Math.floor(vertices.length / 3);
  const outVertices = new Float32Array(vertices.length);
  const outNormals = normals ? new Float32Array(normals.length) : undefined;

  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    const base = vertex * 3;
    const x = vertices[base]!, y = vertices[base + 1]!, z = vertices[base + 2]!;
    let px = 0, py = 0, pz = 0, nx = 0, ny = 0, nz = 0, weightSum = 0;

    for (let influence = 0; influence < 4; influence += 1) {
      const weight = boneWeights[vertex * 4 + influence] ?? 0;
      if (weight <= 0) continue;
      const matrix = boneMatrices[Math.round(boneIndices[vertex * 4 + influence] ?? 0)];
      if (!matrix) continue;
      const [tx, ty, tz] = transformPosition(matrix, x, y, z);
      px += tx * weight;
      py += ty * weight;
      pz += tz * weight;
      weightSum += weight;
      if (outNormals) {
        const [mx, my, mz] = transformNormal(matrix, normals![base]!, normals![base + 1]!, normals![base + 2]!);
        nx += mx * weight;
        ny += my * weight;
        nz += mz * weight;
      }
    }

    if (weightSum <= 0) {
      outVertices[base] = x;
      outVertices[base + 1] = y;
      outVertices[base + 2] = z;
      if (outNormals) {
        outNormals[base] = normals![base]!;
        outNormals[base + 1] = normals![base + 1]!;
        outNormals[base + 2] = normals![base + 2]!;
      }
      continue;
    }

    outVertices[base] = px / weightSum;
    outVertices[base + 1] = py / weightSum;
    outVertices[base + 2] = pz / weightSum;
    if (outNormals) {
      const length = Math.hypot(nx, ny, nz) || 1;
      outNormals[base] = nx / length;
      outNormals[base + 1] = ny / length;
      outNormals[base + 2] = nz / length;
    }
  }
  void indexBuffer;
  return { vertices: outVertices, normals: outNormals };
}
