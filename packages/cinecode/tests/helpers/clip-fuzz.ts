import type {
  Anchor,
  Clip,
  FitMode,
  ShapeType,
  VisualClip,
} from "../../dist/esm/core/types/index.js";
import { createSeededRng, type SeededRng } from "./rng.ts";

export const VISUAL_CLIP_TYPES = [
  "solid",
  "shape",
  "text",
  "image",
  "video",
  "group",
  "scene",
  "component",
  "model3d",
  "multiCamera",
  "svg",
  "particle",
  "noise",
  "audioVisualizer",
  "chromakey",
  "subtitle",
  "dataViz",
  "sticker",
  "gradient-mesh",
  "meshwarp",
  "text3d",
] as const;

export type VisualClipType = (typeof VISUAL_CLIP_TYPES)[number];

export interface FuzzAssets {
  readonly imageSrc?: string;
  readonly videoSrc?: string;
  readonly subtitleSrc?: string;
}

const ANCHORS: readonly Anchor[] = [
  "top-left",
  "top",
  "top-right",
  "left",
  "center",
  "right",
  "bottom-left",
  "bottom",
  "bottom-right",
];

const SHAPES: readonly ShapeType[] = [
  "rectangle",
  "rounded-rectangle",
  "ellipse",
  "line",
  "polygon",
  "path",
];

const FITS: readonly FitMode[] = ["contain", "cover", "fill", "none"];

function color(rng: SeededRng): string {
  return `#${rng.int(0x111111, 0xffffff).toString(16).padStart(6, "0")}`;
}

function transform(rng: SeededRng): VisualClip["transform"] {
  return {
    x: rng.float(-120, 120),
    y: rng.float(-80, 80),
    rotation: rng.float(-180, 180),
    scaleX: rng.float(0.4, 1.6),
    scaleY: rng.float(0.4, 1.6),
    anchor: rng.pick(ANCHORS),
  };
}

function shadow(rng: SeededRng): VisualClip["dropShadow"] | undefined {
  if (rng.next() > 0.35) return undefined;
  return {
    color: color(rng),
    blur: rng.float(0, 8),
    offsetX: rng.float(-12, 12),
    offsetY: rng.float(-12, 12),
  };
}

function stroke(rng: SeededRng) {
  if (rng.next() > 0.45) return undefined;
  return {
    color: color(rng),
    width: rng.float(0.5, 6),
    lineJoin: rng.pick(["miter", "round", "bevel"] as const),
  };
}

function textShadow(rng: SeededRng) {
  if (rng.next() > 0.3) return undefined;
  return {
    color: color(rng),
    blur: rng.float(0, 6),
    offsetX: rng.float(-8, 8),
    offsetY: rng.float(-8, 8),
  };
}

function base(rng: SeededRng): { start: number; duration: number; opacity: number; transform: VisualClip["transform"]; dropShadow: VisualClip["dropShadow"] } {
  return {
    start: 0,
    duration: 1,
    opacity: rng.float(0.4, 1),
    transform: transform(rng),
    dropShadow: shadow(rng),
  };
}

function text(rng: SeededRng): string {
  const alphabet = "ABCxyz 0123";
  const length = rng.int(2, 12);
  let out = "";
  for (let i = 0; i < length; i += 1) out += alphabet[rng.int(alphabet.length)];
  return out.trim() || "A";
}

function sized(rng: SeededRng): { width?: number; height?: number } {
  if (rng.next() < 0.2) return {};
  return { width: rng.float(8, 240), height: rng.float(8, 160) };
}

function shapeClip(rng: SeededRng): VisualClip {
  const shapeType = rng.pick(SHAPES);
  const width = rng.float(8, 240);
  const height = rng.float(4, 160);
  const points = Array.from({ length: rng.int(3, 7) }, () => ({
    x: rng.float(-60, width + 60),
    y: rng.float(-60, height + 60),
  }));
  return {
    ...base(rng),
    type: "shape",
    shapeType,
    ...(shapeType === "polygon" ? { points } : {}),
    ...(shapeType === "path"
      ? {
          path: points.map((point, index) => ({
            command: index === 0 ? ("move" as const) : ("line" as const),
            points: [point],
          })),
        }
      : {}),
    width,
    height,
    radius: rng.float(0, Math.min(width, height) / 2),
    fill: color(rng),
    stroke: stroke(rng),
    shadow: textShadow(rng),
  } as VisualClip;
}

function groupClip(rng: SeededRng): VisualClip {
  const children: VisualClip[] = Array.from({ length: rng.int(1, 3) }, () => {
    const child = shapeClip(rng);
    const childTransform = transform(rng);
    return { ...child, transform: { ...childTransform, x: rng.float(-120, 120), y: rng.float(-80, 80) } } as VisualClip;
  });
  return { ...base(rng), type: "group", children } as VisualClip;
}

function sceneClip(rng: SeededRng): VisualClip {
  return {
    ...base(rng),
    type: "scene",
    ref: "nested",
    width: rng.float(40, 240),
    height: rng.float(30, 160),
    timeline: { tracks: [{ name: "nested-track", kind: "visual", clips: [shapeClip(rng)] }] },
  } as VisualClip;
}

/** Builds one seeded clip of `type`; asset-backed types use the provided sources. */
export function generateClip(
  type: VisualClipType,
  seed: number,
  assets: FuzzAssets = {},
): Clip {
  const rng = createSeededRng(seed);
  const width = rng.float(24, 280);
  const height = rng.float(24, 180);
  switch (type) {
    case "solid":
      return { ...base(rng), type: "solid", color: color(rng), ...sized(rng) } as VisualClip;
    case "shape":
      return shapeClip(rng);
    case "text":
      return {
        ...base(rng),
        type: "text",
        content: text(rng),
        fontSize: rng.float(12, 64),
        lineHeight: rng.float(1, 1.4),
        letterSpacing: rng.float(0, 4),
        align: rng.pick(["left", "center", "right"] as const),
        maxWidth: rng.next() < 0.5 ? rng.float(60, 300) : undefined,
        fill: color(rng),
        stroke: stroke(rng),
        shadow: textShadow(rng),
      } as VisualClip;
    case "image":
      return {
        ...base(rng),
        type: "image",
        src: assets.imageSrc ?? "fuzz-image.png",
        fit: rng.pick(FITS),
        width,
        height,
        flipped: rng.next() < 0.3,
        roundedCorners: rng.next() < 0.3 ? rng.float(0, 20) : undefined,
      } as VisualClip;
    case "video":
      return {
        ...base(rng),
        type: "video",
        src: assets.videoSrc ?? "fuzz-video.mp4",
        fit: rng.pick(FITS),
        width,
        height,
      } as VisualClip;
    case "group":
      return groupClip(rng);
    case "scene":
      return sceneClip(rng);
    case "component":
      return { ...base(rng), type: "component", ref: "missing" } as VisualClip;
    case "model3d":
      return { ...base(rng), type: "model3d", src: "missing.glb", width, height } as VisualClip;
    case "multiCamera":
      return {
        ...base(rng),
        type: "multiCamera",
        src: "missing.glb",
        cameras: {},
        width,
        height,
      } as VisualClip;
    case "svg":
      return {
        ...base(rng),
        type: "svg",
        content: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="10" y="10" width="60" height="40" fill="${color(rng)}"/></svg>`,
        width,
        height,
      } as VisualClip;
    case "particle":
      return {
        ...base(rng),
        type: "particle",
        params: {
          emitRate: rng.float(5, 60),
          lifetime: rng.float(0.5, 2),
          sizeStart: rng.float(2, 12),
          colorStart: color(rng),
        },
        seed: rng.int(1, 999999),
        width,
        height,
      } as VisualClip;
    case "noise":
      return {
        ...base(rng),
        type: "noise",
        params: {
          kind: rng.pick(["simplex", "perlin", "value"] as const),
          dimensions: 2,
          scale: rng.float(0.5, 10),
          seed: rng.int(1, 999999),
        },
        width,
        height,
      } as VisualClip;
    case "audioVisualizer":
      return {
        ...base(rng),
        type: "audioVisualizer",
        trackRef: "fuzz-audio",
        vizType: rng.pick(["bars", "waveform", "radial", "circular"] as const),
        barCount: rng.int(4, 32),
        fill: color(rng),
        width,
        height,
      } as VisualClip;
    case "chromakey":
      return {
        ...base(rng),
        type: "chromakey",
        src: assets.imageSrc ?? "fuzz-image.png",
        keyColor: "#00ff00",
        fit: rng.pick(FITS),
        width,
        height,
      } as VisualClip;
    case "subtitle":
      return {
        ...base(rng),
        type: "subtitle",
        src: assets.subtitleSrc ?? "missing.vtt",
        start: 0,
        duration: 1,
      } as VisualClip;
    case "dataViz":
      return {
        ...base(rng),
        type: "dataViz",
        data: Array.from({ length: rng.int(2, 8) }, () => rng.float(1, 100)),
        chartType: rng.pick(["bar", "line", "scatter"] as const),
      } as VisualClip;
    case "sticker":
      return {
        ...base(rng),
        type: "sticker",
        emoji: rng.pick(["★", "●", "A"]),
        size: rng.float(16, 120),
      } as VisualClip;
    case "gradient-mesh":
      return {
        ...base(rng),
        type: "gradient-mesh",
        gridCols: rng.int(2, 5),
        gridRows: rng.int(2, 5),
        anchors: [],
        width,
        height,
      } as VisualClip;
    case "meshwarp":
      return {
        ...base(rng),
        type: "meshwarp",
        src: assets.imageSrc ?? "fuzz-image.png",
        cols: rng.int(2, 6),
        rows: rng.int(2, 6),
        width,
        height,
      } as VisualClip;
    case "text3d":
      return {
        ...base(rng),
        type: "text3d",
        content: text(rng),
        fontSize: rng.float(16, 72),
        width,
        height,
      } as VisualClip;
    default:
      return { ...base(rng), type: "solid", color: color(rng) } as VisualClip;
  }
}
