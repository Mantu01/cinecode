import type { Anchor, Point, Size } from "./visual.js";
import type {
  AdjustmentClip,
  AudioClip,
  ComponentClip,
  GroupClip,
  ImageClip,
  SceneClip,
  ShapeClip,
  SolidClip,
  SoundClip,
  SubtitleClip,
  TextClip,
  TtsClip,
  VideoClip,
} from "./clips-media.js";
import type {
  AudioVisualizerClip,
  Camera2DClip,
  CanvasClip,
  CelClip,
  ChromaKeyClip,
  DataVizClip,
  GradientMeshClip,
  MeshWarpClip,
  Model3dClip,
  MultiCameraClip,
  NoiseClip,
  ParticleClip,
  StickerClip,
  SvgClip,
  Text3dClip,
} from "./clips-advanced.js";

export * from "./clips-base.js";
export * from "./clips-media.js";
export * from "./clips-advanced.js";

export type Clip =
  | VideoClip | ImageClip | TextClip | ShapeClip | SolidClip | GroupClip
  | SceneClip | ComponentClip | AudioClip | SoundClip | TtsClip | Model3dClip
  | SvgClip | ParticleClip | NoiseClip | AudioVisualizerClip | ChromaKeyClip
  | SubtitleClip | DataVizClip | StickerClip | GradientMeshClip | MeshWarpClip
  | Text3dClip | MultiCameraClip | AdjustmentClip | CanvasClip | CelClip | Camera2DClip;

export type VisualClip = Exclude<Clip, AudioClip | SoundClip | TtsClip>;

export function clipName(clip: Clip): string {
  if (typeof clip === "object" && "name" in clip && typeof clip.name === "string") {
    return clip.name;
  }
  switch (clip.type) {
    case "video":
    case "image":
    case "audio":
      return clip.src;
    case "text":
      return clip.content.length > 20 ? `${clip.content.slice(0, 20)}…` : clip.content;
    case "shape":
      return clip.shapeType;
    case "solid":
      return `solid(${typeof clip.color === "string" ? clip.color : clip.color.type})`;
    case "scene":
    case "component":
    case "sound":
      return clip.ref;
    case "tts":
      return clip.text.length > 20 ? `${clip.text.slice(0, 20)}…` : clip.text;
    case "model3d":
      return clip.src;
    case "svg":
      return clip.src ?? "inline-svg";
    case "particle":
      return `particle(${clip.params.emitRate}/s)`;
    case "noise":
      return `noise(${clip.params.kind})`;
    case "audioVisualizer":
      return `viz(${clip.trackRef})`;
    case "chromakey":
      return clip.src;
    case "subtitle":
      return clip.src ?? clip.text ?? "subtitle";
    case "dataViz":
      return `chart(${clip.chartType})`;
    case "sticker":
      return clip.emoji;
    case "gradient-mesh":
      return `mesh(${clip.gridCols}x${clip.gridRows})`;
    case "meshwarp":
      return clip.src;
    case "text3d":
      return clip.content.length > 20 ? `${clip.content.slice(0, 20)}…` : clip.content;
    case "group":
      return `group(${clip.children.length})`;
    case "canvas":
      return clip.id ?? (clip.module ? `canvas(${clip.module})` : "canvas");
    case "cel":
      return clip.id ?? "cel";
    case "camera2d":
      return clip.id ?? "camera2d";
  }
  return "clip";
}

export function isAudioClip(clip: Clip): clip is AudioClip | SoundClip | TtsClip {
  return clip.type === "audio" || clip.type === "sound" || clip.type === "tts";
}

export function clipSize(clip: VisualClip): Size | undefined {
  if (
    clip.type === "shape" ||
    clip.type === "solid" ||
    clip.type === "svg" ||
    clip.type === "particle" ||
    clip.type === "audioVisualizer" ||
    clip.type === "chromakey" ||
    clip.type === "canvas"
  ) {
    if (clip.width !== undefined && clip.height !== undefined) {
      return { width: clip.width, height: clip.height };
    }
  }
  return undefined;
}

export function clipAnchorOffset(clip: VisualClip, anchor: Anchor): Point {
  const size = clipSize(clip);
  if (size === undefined) {
    return { x: 0, y: 0 };
  }
  switch (anchor) {
    case "top-left":
      return { x: 0, y: 0 };
    case "top":
      return { x: size.width / 2, y: 0 };
    case "top-right":
      return { x: size.width, y: 0 };
    case "left":
      return { x: 0, y: size.height / 2 };
    case "center":
      return { x: size.width / 2, y: size.height / 2 };
    case "right":
      return { x: size.width, y: size.height / 2 };
    case "bottom-left":
      return { x: 0, y: size.height };
    case "bottom":
      return { x: size.width / 2, y: size.height };
    case "bottom-right":
      return { x: size.width, y: size.height };
  }
}
