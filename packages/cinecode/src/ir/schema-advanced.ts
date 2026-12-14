import { z } from "zod";
import { AirTimeValueSchema, AirUnitValueSchema, BaseNodeProps } from "./schema-base.js";
import { AirCameraDofSchema } from "./schema-anime.js";

const MaterialOverrideSchema = z.object({
  slotName: z.string().min(1),
  color: z.string().optional(),
  metallic: z.number().min(0).max(1).optional(),
  roughness: z.number().min(0).max(1).optional(),
  emissive: z.string().optional(),
  emissiveIntensity: z.number().nonnegative().optional(),
  opacity: z.number().min(0).max(1).optional(),
}).strict();

const LightingSchema = z.object({
  ambient: z.object({ color: z.string().optional(), intensity: z.number().nonnegative().optional() }).strict().optional(),
  directional: z.object({
    color: z.string().optional(),
    intensity: z.number().nonnegative().optional(),
    direction: z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]).optional(),
    castShadows: z.boolean().optional(),
    shadowSoftness: z.number().nonnegative().optional(),
    shadowResolution: z.number().int().positive().optional(),
  }).strict().optional(),
}).strict();

export const AirCanvasClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("canvas"),
  width: AirUnitValueSchema.optional(),
  height: AirUnitValueSchema.optional(),
  seed: z.number().finite().optional(),
  draw: z.unknown().optional(),
  module: z.string().min(1).optional(),
  exportName: z.string().min(1).optional(),
  params: z.record(z.string(), z.unknown()).optional(),
}).strict();

export const AirModel3dClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("model3d"),
  src: z.string().min(1),
  scene3d: z.unknown().optional(),
  backend: z.enum(["auto", "software", "webgl"]).optional(),
  width: AirUnitValueSchema.optional(),
  height: AirUnitValueSchema.optional(),
  camera: z.object({
    orbit: z.boolean().optional(),
    radius: z.number().positive().optional(),
    speed: z.number().finite().optional(),
  }).strict().optional(),
  lighting: LightingSchema.optional(),
  materialOverrides: z.array(MaterialOverrideSchema).optional(),
  animation: z.object({
    clipName: z.string().optional(),
    speed: z.number().positive().optional(),
    loop: z.boolean().optional(),
  }).strict().optional(),
}).strict();

export const AirMultiCameraClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("multiCamera"),
  src: z.string().min(1),
  cameras: z.record(z.string(), z.record(z.string(), z.unknown())),
  switches: z.array(z.object({
    timestampSeconds: z.number().nonnegative(),
    targetCameraId: z.string().min(1),
    transitionType: z.enum(["cut", "dissolve", "wipe"]),
    transitionDurationSeconds: z.number().nonnegative().optional(),
  }).strict()).optional(),
  defaultCameraId: z.string().min(1).optional(),
  width: AirUnitValueSchema.optional(),
  height: AirUnitValueSchema.optional(),
  background: z.string().optional(),
  lighting: LightingSchema.optional(),
  materialOverrides: z.array(MaterialOverrideSchema).optional(),
  animation: z.object({
    clipName: z.string().optional(),
    speed: z.number().positive().optional(),
    loop: z.boolean().optional(),
  }).strict().optional(),
  wipeDirection: z.enum(["left", "right", "up", "down"]).optional(),
}).strict();

export const AirText3dClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("text3d"),
  text: z.string().optional(),
  content: z.string().optional(),
  fontFamily: z.string().min(1).optional(),
  fontWeight: z.union([z.number(), z.string()]).optional(),
  fontStyle: z.string().optional(),
  fontSize: z.number().positive().optional(),
  extrusionDepth: z.number().positive().optional(),
  bevel: z.boolean().optional(),
  bevelDepth: z.number().nonnegative().optional(),
  frontColor: z.string().optional(),
  sideColor: z.string().optional(),
  backColor: z.string().optional(),
  rotationY: z.number().finite().optional(),
  rotationX: z.number().finite().optional(),
  width: AirUnitValueSchema.optional(),
  height: AirUnitValueSchema.optional(),
}).strict();

export const AirSvgClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("svg"),
  src: z.string().min(1).optional(),
  content: z.string().min(1).optional(),
  width: AirUnitValueSchema.optional(),
  height: AirUnitValueSchema.optional(),
}).strict();

export const AirParticleClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("particle"),
  params: z.object({
    emitRate: z.number().nonnegative(),
    lifetime: z.number().positive(),
    velocity: z.number().finite().optional(),
    gravity: z.number().finite().optional(),
    sizeStart: z.number().positive(),
    sizeEnd: z.number().nonnegative().optional(),
    colorStart: z.string().min(1),
    colorEnd: z.string().min(1).optional(),
    blending: z.enum(["additive", "normal"]).optional(),
    emitterShape: z.enum(["point", "circle", "rectangle"]).optional(),
    emitterRadius: z.number().nonnegative().optional(),
    emitterWidth: z.number().nonnegative().optional(),
    emitterHeight: z.number().nonnegative().optional(),
    debug: z.boolean().optional(),
  }).strict(),
  seed: z.number().finite().optional(),
  width: AirUnitValueSchema.optional(),
  height: AirUnitValueSchema.optional(),
}).strict();

export const AirNoiseClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("noise"),
  params: z.object({
    kind: z.enum(["simplex", "perlin", "value"]),
    dimensions: z.union([z.literal(2), z.literal(3)]),
    scale: z.number().positive(),
    offsetX: z.number().finite().optional(),
    offsetY: z.number().finite().optional(),
    animationSpeed: z.number().finite().optional(),
    seed: z.number().finite().optional(),
    outputType: z.enum(["luminance", "rgb", "rgba"]).optional(),
  }).strict(),
  width: AirUnitValueSchema.optional(),
  height: AirUnitValueSchema.optional(),
}).strict();

export const AirAudioVisualizerClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("audioVisualizer"),
  trackRef: z.string().min(1),
  vizType: z.enum(["bars", "waveform", "radial", "circular"]).default("bars"),
  barCount: z.number().int().positive().optional(),
  barWidth: z.number().positive().optional(),
  barGap: z.number().nonnegative().optional(),
  frequencyScale: z.enum(["linear", "logarithmic"]).optional(),
  smoothing: z.number().min(0).max(1).optional(),
  fill: z.string().optional(),
  mirror: z.boolean().optional(),
  width: AirUnitValueSchema.optional(),
  height: AirUnitValueSchema.optional(),
}).strict();

export const AirDataVizClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("dataViz"),
  data: z.array(z.union([
    z.number().finite(),
    z.object({ label: z.string(), value: z.number().finite() }).strict(),
  ])),
  chartType: z.enum(["bar", "line", "scatter"]).default("bar"),
  xAxisLabel: z.string().optional(),
  yAxisLabel: z.string().optional(),
  colors: z.array(z.string()).optional(),
  showValues: z.boolean().optional(),
  animDuration: z.number().nonnegative().optional(),
}).strict();

export const AirGradientMeshClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("gradient-mesh"),
  gridCols: z.number().int().positive(),
  gridRows: z.number().int().positive(),
  anchors: z.array(z.object({ x: z.number().finite(), y: z.number().finite(), color: z.string().min(1) }).strict()),
  width: AirUnitValueSchema.optional(),
  height: AirUnitValueSchema.optional(),
}).strict();

export const AirMeshWarpClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("meshwarp"),
  src: z.string().min(1),
  cols: z.number().int().positive(),
  rows: z.number().int().positive(),
  warpPoints: z.array(z.object({
    col: z.number().int().nonnegative(),
    row: z.number().int().nonnegative(),
    dx: z.number().finite(),
    dy: z.number().finite(),
  }).strict()).optional(),
  animated: z.boolean().optional(),
  width: AirUnitValueSchema.optional(),
  height: AirUnitValueSchema.optional(),
}).strict();

export const AirStickerClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("sticker"),
  emoji: z.string().min(1),
  size: z.number().positive(),
  font: z.string().optional(),
}).strict();

export const AirChromaKeyClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("chromakey"),
  src: z.string().min(1),
  keyColor: z.string().optional(),
  similarity: z.number().min(0).max(1).optional(),
  spillSuppress: z.number().min(0).max(1).optional(),
  softness: z.number().min(0).max(1).optional(),
  fit: z.enum(["contain", "cover", "fill", "none"]).optional(),
  width: AirUnitValueSchema.optional(),
  height: AirUnitValueSchema.optional(),
}).strict();

export const AirSoundClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("sound"),
  ref: z.string().min(1),
  volume: z.number().min(0).max(2).optional(),
  pan: z.number().min(-1).max(1).optional(),
  muted: z.boolean().optional(),
  busId: z.string().min(1).optional(),
  speed: z.number().positive().optional(),
  fadeIn: AirTimeValueSchema.optional(),
  fadeOut: AirTimeValueSchema.optional(),
  params: z.record(z.string(), z.unknown()).optional(),
}).strict();

export const AirComponentClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("component"),
  ref: z.string().min(1),
  props: z.record(z.string(), z.unknown()).optional(),
  timeline: z.unknown().optional(),
}).strict();

export const AirTtsClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("tts"),
  text: z.string().min(1),
  voice: z.string().optional(),
  speed: z.number().positive().optional(),
  pitch: z.number().positive().optional(),
  language: z.string().optional(),
  engine: z.enum(["edge", "system"]).optional(),
  volume: z.number().min(0).max(2).optional(),
  pan: z.number().min(-1).max(1).optional(),
  muted: z.boolean().optional(),
  busId: z.string().min(1).optional(),
}).strict();

export const AirCelClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("cel"),
  frames: z.array(z.record(z.string(), z.unknown())).optional(),
  cues: z.array(z.object({
    atFrame: z.number().int().nonnegative(),
    item: z.record(z.string(), z.unknown()),
  }).strict()).optional(),
  playMode: z.enum(["once", "loop", "pingpong", "manual"]).optional(),
  index: z.number().finite().optional(),
  width: AirUnitValueSchema.optional(),
  height: AirUnitValueSchema.optional(),
}).strict();

export const AirCamera2DClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("camera2d"),
  x: z.number().finite().optional(),
  y: z.number().finite().optional(),
  zoom: z.number().positive().finite().optional(),
  rotation: z.number().finite().optional(),
  anchor: z.enum(["top-left", "top", "top-right", "left", "center", "right", "bottom-left", "bottom", "bottom-right"]).optional(),
  pivot: z.object({ x: z.number().finite(), y: z.number().finite() }).strict().optional(),
  follow: z.string().min(1).optional(),
  followDamping: z.number().min(0).max(0.99).optional(),
  followOffset: z.object({ x: z.number().finite(), y: z.number().finite() }).strict().optional(),
  dof: AirCameraDofSchema.optional(),
  shake: z.object({
    trauma: z.number().min(0).max(1),
    maxOffset: z.number().nonnegative().optional(),
    maxRotation: z.number().nonnegative().optional(),
    frequency: z.number().positive().optional(),
    seed: z.number().int().nonnegative().optional(),
  }).strict().optional(),
  priority: z.number().finite().optional(),
}).strict();
