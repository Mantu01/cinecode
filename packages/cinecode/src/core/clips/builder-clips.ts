import type {
  GradientMeshClip,
  MeshWarpClip,
  Text3dClip,
} from "../types/clips.js";
import { assertKnownKeys, COMMON_VISUAL_KEYS } from "./validate.js";

const GRADIENT_MESH_KEYS: readonly string[] = [
  ...COMMON_VISUAL_KEYS,
  "gridCols", "gridRows", "anchors", "width", "height",
];
const TEXT3D_KEYS: readonly string[] = [
  ...COMMON_VISUAL_KEYS,
  "content", "fontFamily", "fontWeight", "fontStyle", "fontSize", "extrusionDepth", "bevel",
  "bevelDepth", "frontColor", "sideColor", "backColor", "rotationY", "rotationX", "rotationZ", "width", "height",
  "text", "depth", "color", "material",
];
const MESHWARP_KEYS: readonly string[] = [
  ...COMMON_VISUAL_KEYS,
  "src", "cols", "rows", "warpPoints", "animated", "displacements", "width", "height",
];

export function gradientMeshClip(
  props: { gridCols: number; gridRows: number; anchors: GradientMeshClip["anchors"] },
  overrides: Partial<GradientMeshClip> = {},
): GradientMeshClip {
  assertKnownKeys(overrides as Record<string, unknown>, GRADIENT_MESH_KEYS, "gradientMeshClip");
  return { type: "gradient-mesh", ...props, ...overrides };
}

export function text3dClip(props: Omit<Text3dClip, "type">): Text3dClip {
  assertKnownKeys(props as Record<string, unknown>, TEXT3D_KEYS, "text3dClip");
  return { type: "text3d", ...props };
}

export function meshWarpClip(
  src: string,
  params: { cols: number; rows: number },
  overrides: Partial<MeshWarpClip> = {},
): MeshWarpClip {
  assertKnownKeys(overrides as Record<string, unknown>, MESHWARP_KEYS, "meshWarpClip");
  return { type: "meshwarp", src, ...params, ...overrides };
}
