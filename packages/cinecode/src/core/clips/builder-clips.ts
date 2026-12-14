import type {
  DataVizClip,
  GradientMeshClip,
  MeshWarpClip,
  StickerClip,
  Text3dClip,
} from "../types/clips.js";
import { createError, ErrorCode } from "../../errors/index.js";
import { COMMON_VISUAL_KEYS } from "./factories-validation.js";

export function validateBuilderOptions(
  options: Record<string, unknown>,
  validKeys: readonly string[],
  kind: string,
): void {
  for (const key of Object.keys(options)) {
    if (!validKeys.includes(key)) {
      throw createError(ErrorCode.CC1014, {
        kind: `${kind} option`,
        name: key,
        available: validKeys.join(", "),
      });
    }
  }
}

const DATAVIZ_KEYS: readonly string[] = [
  ...COMMON_VISUAL_KEYS,
  "chartType", "data", "xAxisLabel", "yAxisLabel", "colors", "showValues", "animDuration",
  "color", "width", "height", "title",
];
const STICKER_KEYS: readonly string[] = [
  ...COMMON_VISUAL_KEYS,
  "emoji", "size", "font", "fit",
];
const GRADIENT_MESH_KEYS: readonly string[] = [
  ...COMMON_VISUAL_KEYS,
  "gridCols", "gridRows", "anchors", "width", "height",
];
const TEXT3D_KEYS: readonly string[] = [
  ...COMMON_VISUAL_KEYS,
  "content", "fontFamily", "fontWeight", "fontStyle", "fontSize", "extrusionDepth", "bevel",
  "bevelDepth", "frontColor", "sideColor", "backColor", "rotationY", "rotationX", "width", "height",
  "text", "depth", "color", "material",
];
const MESHWARP_KEYS: readonly string[] = [
  ...COMMON_VISUAL_KEYS,
  "src", "cols", "rows", "warpPoints", "animated", "displacements", "width", "height",
];

export function dataVizClip(props: Omit<DataVizClip, "type">): DataVizClip {
  validateBuilderOptions(props as Record<string, unknown>, DATAVIZ_KEYS, "dataVizClip");
  return { type: "dataViz", ...props };
}

export function stickerClip(emoji: string, size: number, overrides: Partial<StickerClip> = {}): StickerClip {
  validateBuilderOptions(overrides as Record<string, unknown>, STICKER_KEYS, "stickerClip");
  return { type: "sticker", emoji, size, ...overrides };
}

export function gradientMeshClip(
  props: { gridCols: number; gridRows: number; anchors: GradientMeshClip["anchors"] },
  overrides: Partial<GradientMeshClip> = {},
): GradientMeshClip {
  validateBuilderOptions(overrides as Record<string, unknown>, GRADIENT_MESH_KEYS, "gradientMeshClip");
  return { type: "gradient-mesh", ...props, ...overrides };
}

export function text3dClip(props: Omit<Text3dClip, "type">): Text3dClip {
  validateBuilderOptions(props as Record<string, unknown>, TEXT3D_KEYS, "text3dClip");
  return { type: "text3d", ...props };
}

export function meshWarpClip(
  src: string,
  params: { cols: number; rows: number },
  overrides: Partial<MeshWarpClip> = {},
): MeshWarpClip {
  validateBuilderOptions(overrides as Record<string, unknown>, MESHWARP_KEYS, "meshWarpClip");
  return { type: "meshwarp", src, ...params, ...overrides };
}
