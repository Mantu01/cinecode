import type { GLTFAPI, GLTFAnimation } from "./gltf-parser.js";

function componentSize(componentType: number): number {
  switch (componentType) {
    case 5120:
    case 5121:
      return 1;
    case 5122:
    case 5123:
      return 2;
    default:
      return 4;
  }
}

function elementCountForType(type: string): number {
  switch (type) {
    case "SCALAR": return 1;
    case "VEC2": return 2;
    case "VEC3": return 3;
    case "VEC4": return 4;
    case "MAT4": return 16;
    default: return 1;
  }
}

export function buildGltfAnimations(anims: Array<Record<string, unknown>>): GLTFAnimation[] {
  return anims.map((anim) => ({
    name: anim.name as string | undefined,
    channels:
      (anim.channels as Array<{ sampler: number; target: { path: string; node: number } }>)?.map((c) => ({
        ...c,
        target: { ...c.target, path: c.target.path as "translation" | "rotation" | "scale" | "weights" },
      })) ?? [],
    samplers:
      (anim.samplers as Array<{ input: number; output: number; interpolation?: string }>)?.map((s) => ({
        ...s,
        interpolation: s.interpolation as "LINEAR" | "STEP" | "CUBICSPLINE" | undefined,
      })) ?? [],
  }));
}

/** Reads typed array values from a glTF accessor (honoring bufferView byteOffset). */
export function getAccessorData(
  api: GLTFAPI,
  accessorIndex: number,
): Float32Array | Uint16Array | Uint8Array | Int16Array | Int8Array | Uint32Array {
  const accessor = api.accessors[accessorIndex];
  if (!accessor) throw new Error(`Missing GLTF accessor ${accessorIndex}`);
  const bufferViewIdx = accessor.bufferView ?? 0;
  const bufferView = api.bufferViews[bufferViewIdx];
  if (!bufferView) throw new Error(`Accessor ${accessorIndex} references missing buffer view`);
  const buffer = api.buffers[bufferView.buffer];
  if (!buffer) throw new Error(`BufferView ${bufferViewIdx} references missing buffer`);

  const compBytes = componentSize(accessor.componentType);
  const stride = elementCountForType(accessor.type);
  const length = accessor.count * compBytes * stride;
  const offset = bufferView.byteOffset + accessor.byteOffset;
  const raw = buffer.data.subarray(offset, offset + length);
  // Copy into aligned buffer when byteOffset is not naturally aligned for 16/32-bit typed arrays
  const aligned = raw.byteOffset % compBytes === 0 ? raw : raw.slice();
  const count = Math.floor(aligned.byteLength / compBytes);

  switch (accessor.componentType) {
    case 5120: return new Int8Array(aligned.buffer, aligned.byteOffset, count);
    case 5121: return new Uint8Array(aligned.buffer, aligned.byteOffset, count);
    case 5122: return new Int16Array(aligned.buffer, aligned.byteOffset, count);
    case 5123: return new Uint16Array(aligned.buffer, aligned.byteOffset, count);
    case 5125: return new Uint32Array(aligned.buffer, aligned.byteOffset, count);
    case 5126: return new Float32Array(aligned.buffer, aligned.byteOffset, count);
    default: throw new Error(`Unknown component type: ${accessor.componentType}`);
  }
}
