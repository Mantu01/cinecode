import { z } from "zod";
import {
  AirBlendModeSchema,
  AirEditOpSchema,
  AirPaintSchema,
  AirTimeValueSchema,
  AirTransitionNodeSchema,
  AirUnitValueSchema,
  BaseNodeProps,
} from "./schema-base.js";
import { AirRigBoneSchema } from "./schema-anime.js";
import {
  AirAudioVisualizerClipSchema,
  AirCamera2DClipSchema,
  AirCanvasClipSchema,
  AirCelClipSchema,
  AirChromaKeyClipSchema,
  AirComponentClipSchema,
  AirDataVizClipSchema,
  AirGradientMeshClipSchema,
  AirMeshWarpClipSchema,
  AirModel3dClipSchema,
  AirMultiCameraClipSchema,
  AirNoiseClipSchema,
  AirParticleClipSchema,
  AirSoundClipSchema,
  AirStickerClipSchema,
  AirSvgClipSchema,
  AirText3dClipSchema,
  AirTtsClipSchema,
} from "./schema-advanced.js";

export * from "./schema-base.js";
export * from "./schema-advanced.js";

export const AirTextClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("text"),
  text: z.string(),
  fontSize: z.number().positive().optional(),
  fontFamily: z.string().min(1).optional(),
  color: z.string().min(1).optional(),
  textAlign: z.enum(["left", "center", "right"]).optional(),
  lang: z.string().min(1).optional(),
  maxWidth: z.number().positive().optional(),
}).strict();

export const AirShapeClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("shape"),
  shape: z.enum(["rectangle", "rounded-rectangle", "ellipse", "line", "polygon", "path"]),
  width: AirUnitValueSchema.optional(),
  height: AirUnitValueSchema.optional(),
  radius: z.number().nonnegative().optional(),
  d: z.string().min(1).optional(),
  morphKeyframes: z.array(z.object({
    at: AirTimeValueSchema,
    d: z.string().min(1).optional(),
    path: z.array(z.object({
      command: z.enum(["move", "line", "cubic", "quad", "arc", "close"]),
      points: z.array(z.object({ x: z.number().finite(), y: z.number().finite() }).strict()),
    }).strict()).optional(),
    points: z.array(z.object({ x: z.number().finite(), y: z.number().finite() }).strict()).optional(),
    easing: z.string().min(1).optional(),
  }).strict()).optional(),
  fill: AirPaintSchema.optional(),
  stroke: z.string().min(1).optional(),
  strokeWidth: z.number().nonnegative().optional(),
}).strict();

export const AirSolidClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("solid"),
  color: AirPaintSchema,
  width: AirUnitValueSchema.optional(),
  height: AirUnitValueSchema.optional(),
}).strict();

export const AirImageClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("image"),
  src: z.string().min(1),
  width: AirUnitValueSchema.optional(),
  height: AirUnitValueSchema.optional(),
}).strict();

export const AirVideoClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("video"),
  src: z.string().min(1),
  width: AirUnitValueSchema.optional(),
  height: AirUnitValueSchema.optional(),
  volume: z.number().min(0).max(2).optional(),
  trimStart: AirTimeValueSchema.optional(),
  trimEnd: AirTimeValueSchema.optional(),
  speed: z.number().positive().optional(),
  edits: z.array(AirEditOpSchema).optional(),
}).strict();

export const AirAudioDuckSchema = z.object({
  source: z.string().min(1),
  by: z.number().min(0).max(60).optional(),
  threshold: z.number().finite().optional(),
  ratio: z.number().min(1).optional(),
  attackMs: z.number().nonnegative().optional(),
  releaseMs: z.number().nonnegative().optional(),
}).strict();

export const AirAudioTrimSchema = z.union([
  AirTimeValueSchema,
  z.object({
    start: AirTimeValueSchema.optional(),
    end: AirTimeValueSchema.optional(),
  }).strict(),
]);

export const AirAudioFadeSchema = z.union([
  AirTimeValueSchema,
  z.object({
    in: AirTimeValueSchema.optional(),
    out: AirTimeValueSchema.optional(),
  }).strict(),
]);

export const AirAudioClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("audio"),
  src: z.string().min(1),
  volume: z.number().min(0).max(2).optional(),
  pan: z.number().min(-1).max(1).optional(),
  muted: z.boolean().optional(),
  busId: z.string().min(1).optional(),
  offset: AirTimeValueSchema.optional(),
  trim: AirAudioTrimSchema.optional(),
  fade: AirAudioFadeSchema.optional(),
  fadeIn: AirTimeValueSchema.optional(),
  fadeOut: AirTimeValueSchema.optional(),
  duck: AirAudioDuckSchema.optional(),
  speed: z.number().positive().optional(),
  edits: z.array(AirEditOpSchema).optional(),
}).strict();

export const AirAdjustmentClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("adjustment"),
  width: AirUnitValueSchema.optional(),
  height: AirUnitValueSchema.optional(),
  scope: z.enum(["below", "folder"]).optional(),
}).strict();

export const AirSubtitleClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("subtitle"),
  src: z.string().min(1).optional(),
  text: z.string().optional(),
  placement: z.enum(["bottom", "top", "custom"]).optional(),
  customY: z.number().finite().optional(),
  charReveal: z.boolean().optional(),
}).strict();

export const AirLeafNodeSchema = z.discriminatedUnion("type", [
  AirTextClipSchema,
  AirShapeClipSchema,
  AirSolidClipSchema,
  AirImageClipSchema,
  AirVideoClipSchema,
  AirAudioClipSchema,
  AirAdjustmentClipSchema,
  AirSubtitleClipSchema,
  AirCanvasClipSchema,
  AirModel3dClipSchema,
  AirMultiCameraClipSchema,
  AirText3dClipSchema,
  AirSvgClipSchema,
  AirParticleClipSchema,
  AirNoiseClipSchema,
  AirAudioVisualizerClipSchema,
  AirDataVizClipSchema,
  AirGradientMeshClipSchema,
  AirMeshWarpClipSchema,
  AirStickerClipSchema,
  AirChromaKeyClipSchema,
  AirSoundClipSchema,
  AirTtsClipSchema,
  AirComponentClipSchema,
  AirCelClipSchema,
  AirCamera2DClipSchema,
]);

export type AirContainerChild = AirLeafNode | AirContainerNode | AirTransitionNode;

export interface AirContainerNode extends Readonly<Omit<z.infer<ReturnType<typeof createBaseContainerShape>>, "children">> {
  readonly children: readonly AirContainerChild[];
}

function createBaseContainerShape() {
  return z.object({
    ...BaseNodeProps,
    type: z.enum(["scene", "sequence", "parallel", "stack", "row", "column", "grid", "group"]),
    compositing: z.enum(["passthrough", "isolated"]).optional(),
    width: AirUnitValueSchema.optional(),
    height: AirUnitValueSchema.optional(),
    gap: AirUnitValueSchema.optional(),
    padding: AirUnitValueSchema.optional(),
    alignment: z.enum(["start", "center", "end", "stretch"]).optional(),
    justify: z.enum(["start", "center", "end", "space-between", "space-around"]).optional(),
    wrap: z.boolean().optional(),
    stagger: AirTimeValueSchema.optional(),
    columns: z.number().int().positive().optional(),
    skeleton: z.array(AirRigBoneSchema).optional(),
    pose: z.record(z.string().min(1), z.number().finite()).optional(),
  });
}

export const AirContainerChildSchema: z.ZodType<AirContainerChild> = z.lazy(() =>
  z.union([AirLeafNodeSchema, AirContainerNodeSchema, AirTransitionNodeSchema]),
);

export const AirContainerNodeSchema: z.ZodType<AirContainerNode> = z.lazy(() =>
  createBaseContainerShape().extend({
    children: z.array(AirContainerChildSchema),
  }).strict(),
);

export const AirNodeSchema: z.ZodType<AirNode> = z.union([AirLeafNodeSchema, AirContainerNodeSchema, AirTransitionNodeSchema]);

export const AirTrackMatteSchema = z.object({
  trackId: z.string().min(1),
  mode: z.enum(["alpha", "alpha-inverted", "luma", "luma-inverted"]),
}).strict();

export const AirTrackSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["visual", "video", "audio", "subtitle", "folder"]).optional(),
  parentTrackId: z.string().min(1).optional(),
  compositing: z.enum(["passthrough", "isolated"]).optional(),
  blendMode: AirBlendModeSchema.optional(),
  blend: AirBlendModeSchema.optional(),
  visible: z.boolean().optional(),
  solo: z.boolean().optional(),
  locked: z.boolean().optional(),
  muted: z.boolean().optional(),
  volume: z.number().min(0).max(2).optional(),
  busId: z.string().min(1).optional(),
  opacity: z.number().min(0).max(1).optional(),
  trackMatte: AirTrackMatteSchema.optional(),
  timeStep: z.number().int().min(1).optional(),
  holdFrames: z.number().int().min(1).optional(),
  timeScale: z.number().positive().finite().optional(),
  loop: z.union([z.boolean(), z.literal("pingpong")]).optional(),
  depth: z.number().finite().optional(),
  parallax: z.union([
    z.number().finite(),
    z.object({ x: z.number().finite(), y: z.number().finite() }).strict(),
  ]).optional(),
  clips: z.array(AirNodeSchema),
}).strict();

export const AirOutputDescriptorSchema = z.object({
  path: z.string().min(1),
  format: z.string().min(1).optional(),
  quality: z.enum(["draft", "preview", "final", "lossless"]).optional(),
  crf: z.number().int().min(0).max(63).optional(),
}).strict();

export const AirSizeSchema = z.union([
  z.string().min(1),
  z.tuple([z.number().int().positive(), z.number().int().positive()]),
  z.object({
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  }).strict(),
]);

export const AirAudioBusSchema = z.object({
  id: z.string().min(1),
  parentBusId: z.string().min(1).optional(),
  gain: z.number().finite().optional(),
  pan: z.number().min(-1).max(1).optional(),
  mute: z.boolean().optional(),
  solo: z.boolean().optional(),
  effects: z.array(z.record(z.string(), z.unknown())).optional(),
}).strict();

export const AirAudioConfigSchema = z.object({
  sampleRate: z.number().int().positive().optional(),
  channels: z.number().int().positive().optional(),
  masterVolume: z.number().min(0).max(2).optional(),
  buses: z.array(AirAudioBusSchema).optional(),
  normalize: z.union([
    z.boolean(),
    z.object({
      targetLufs: z.number().finite().optional(),
      truePeak: z.number().finite().optional(),
    }).strict(),
  ]).optional(),
}).strict();

export const AirMarkerEntrySchema = z.object({
  id: z.string().min(1).optional(),
  time: AirTimeValueSchema.optional(),
  frame: z.number().int().nonnegative().optional(),
  label: z.string().min(1),
  color: z.string().min(1).optional(),
  note: z.string().optional(),
}).strict();

export const AirWorkAreaSchema = z.object({
  inFrame: z.number().int().nonnegative(),
  outFrame: z.number().int().nonnegative(),
}).strict();

export const AirDocumentSchema = z.object({
  $schema: z.string().optional(),
  ir: z.literal("1"),
  name: z.string().min(1).default("untitled"),
  size: AirSizeSchema,
  fps: z.number().positive().max(240).default(30),
  duration: AirTimeValueSchema.optional(),
  defaultDuration: AirTimeValueSchema.optional(),
  readingWpm: z.number().positive().default(180).optional(),
  minTextDuration: AirTimeValueSchema.optional(),
  markers: z.union([z.record(z.string().min(1), AirTimeValueSchema), z.array(AirMarkerEntrySchema)]).optional(),
  workArea: AirWorkAreaSchema.optional(),
  background: z.string().optional(),
  safeArea: z.boolean().optional(),
  lang: z.string().optional(),
  audio: AirAudioConfigSchema.optional(),
  tracks: z.array(AirTrackSchema).min(1),
  outputs: z.array(AirOutputDescriptorSchema).optional(),
}).strict();

export type AirTimeValue = z.infer<typeof AirTimeValueSchema>;
export type AirEditOp = z.infer<typeof AirEditOpSchema>;
export type AirTransitionNode = z.infer<typeof AirTransitionNodeSchema>;
export type AirAudioClip = z.infer<typeof AirAudioClipSchema>;
export type AirLeafNode = z.infer<typeof AirLeafNodeSchema>;
export type AirNode = AirLeafNode | AirContainerNode | AirTransitionNode;
export type AirTrack = z.infer<typeof AirTrackSchema>;
export type AirOutputDescriptor = z.infer<typeof AirOutputDescriptorSchema>;
export type AirDocument = z.infer<typeof AirDocumentSchema>;

export function generateAirSchemaJson(): string {
  const schema = z.toJSONSchema(AirDocumentSchema, { target: "draft-2020-12" }) as Record<string, unknown>;
  schema.$id = "https://cinecode.dev/schemas/cinecode.air.schema.json";
  schema.title = "Cinecode Authoring IR v1";
  return JSON.stringify(schema, null, 2) + "\n";
}
