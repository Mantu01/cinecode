import { z } from "zod";

export const AirTimeValueSchema = z.union([z.number().nonnegative().finite(), z.string().min(1)]);
export const AirUnitValueSchema = z.union([z.number().finite(), z.string().min(1)]);

export const AirPositionSchema = z.object({
  x: AirUnitValueSchema,
  y: AirUnitValueSchema,
}).strict();

export const AirTransitionMarkerSchema = z.object({
  name: z.string().min(1),
  duration: AirTimeValueSchema,
  params: z.record(z.string(), z.unknown()).optional(),
}).strict();

export const AirTransitionNodeSchema = z.object({
  type: z.literal("transition"),
  name: z.string().min(1),
  duration: AirTimeValueSchema.optional(),
  for: AirTimeValueSchema.optional(),
  params: z.record(z.string(), z.unknown()).optional(),
}).strict();

export const AirAnchorSchema = z.enum([
  "top-left", "top", "top-right", "left", "center", "right", "bottom-left", "bottom", "bottom-right",
]);

export const AirDuringSchema = z.union([
  z.tuple([z.string().min(1), z.string().min(1)]),
  z.object({ from: z.string().min(1), to: z.string().min(1) }).strict(),
]);

export const AirBlendModeSchema = z.enum([
  "normal", "multiply", "screen", "overlay", "add", "darken", "lighten", "soft-light", "difference",
]);

export const AirEffectRefSchema = z.object({
  name: z.string().min(1),
  enabled: z.boolean().optional(),
  from: AirTimeValueSchema.optional(),
  to: AirTimeValueSchema.optional(),
  params: z.record(z.string(), z.unknown()).optional(),
}).strict();

export const AirMaskSchema = z.object({
  kind: z.enum(["shape", "path"]),
  shape: z.union([
    z.object({
      kind: z.literal("rectangle"),
      x: z.number().finite(),
      y: z.number().finite(),
      width: z.number().nonnegative(),
      height: z.number().nonnegative(),
    }).strict(),
    z.object({
      kind: z.literal("ellipse"),
      cx: z.number().finite(),
      cy: z.number().finite(),
      radiusX: z.number().nonnegative(),
      radiusY: z.number().nonnegative(),
    }).strict(),
    z.object({
      kind: z.literal("path"),
      segments: z.array(z.object({
        command: z.enum(["move", "line", "cubic", "quad", "arc", "close"]),
        points: z.array(z.object({ x: z.number().finite(), y: z.number().finite() }).strict()),
      }).strict()),
    }).strict(),
  ]),
  invert: z.boolean().optional(),
}).strict();

export const AirMatteSchema = z.object({
  kind: z.enum(["alpha", "luminance"]),
  source: z.string().min(1),
}).strict();

export const AirEditOpSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("trim"), start: AirTimeValueSchema, end: AirTimeValueSchema }).strict(),
  z.object({ op: z.literal("split"), at: AirTimeValueSchema }).strict(),
  z.object({ op: z.literal("remove"), from: AirTimeValueSchema, to: AirTimeValueSchema }).strict(),
  z.object({
    op: z.literal("speed"),
    factor: z.number().positive(),
    from: AirTimeValueSchema.optional(),
    to: AirTimeValueSchema.optional(),
  }).strict(),
  z.object({
    op: z.literal("overlay"),
    src: z.string().min(1),
    at: AirTimeValueSchema.optional(),
    for: AirTimeValueSchema.optional(),
    track: z.string().min(1).optional(),
    replaceAudio: z.boolean().optional(),
  }).strict(),
]);

const BaseNodeProps = {
  id: z.string().min(1).optional(),
  at: AirTimeValueSchema.optional(),
  for: AirTimeValueSchema.optional(),
  after: z.string().min(1).optional(),
  during: AirDuringSchema.optional(),
  start: AirTimeValueSchema.optional(),
  duration: AirTimeValueSchema.optional(),
  loop: z.boolean().optional(),
  hold: z.boolean().optional(),
  marker: z.string().min(1).optional(),
  opacity: z.number().min(0).max(1).optional(),
  position: AirPositionSchema.optional(),
  anchor: AirAnchorSchema.optional(),
  margin: AirUnitValueSchema.optional(),
  flex: z.number().nonnegative().optional(),
  scale: z.number().positive().optional(),
  rotation: z.number().finite().optional(),
  blend: AirBlendModeSchema.optional(),
  mask: AirMaskSchema.optional(),
  matte: AirMatteSchema.optional(),
  effects: z.array(AirEffectRefSchema).optional(),
  transitionIn: AirTransitionMarkerSchema.optional(),
  transitionOut: AirTransitionMarkerSchema.optional(),
};

export const AirTextClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("text"),
  text: z.string(),
  fontSize: z.number().positive().optional(),
  fontFamily: z.string().min(1).optional(),
  color: z.string().min(1).optional(),
  textAlign: z.enum(["left", "center", "right"]).optional(),
}).strict();

export const AirShapeClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("shape"),
  shape: z.enum(["rectangle", "rounded-rectangle", "ellipse", "line", "polygon", "path"]),
  width: AirUnitValueSchema.optional(),
  height: AirUnitValueSchema.optional(),
  radius: z.number().nonnegative().optional(),
  fill: z.string().min(1).optional(),
  stroke: z.string().min(1).optional(),
  strokeWidth: z.number().nonnegative().optional(),
}).strict();

export const AirSolidClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("solid"),
  color: z.string().min(1),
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
}).strict();

export const AirSubtitleClipSchema = z.object({
  ...BaseNodeProps,
  type: z.literal("subtitle"),
  text: z.string(),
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
]);

export const AirContainerChildSchema = z.union([AirLeafNodeSchema, AirTransitionNodeSchema]);

export const AirContainerNodeSchema = z.object({
  ...BaseNodeProps,
  type: z.enum(["scene", "sequence", "parallel", "stack", "row", "column", "grid", "group"]),
  width: AirUnitValueSchema.optional(),
  height: AirUnitValueSchema.optional(),
  gap: AirUnitValueSchema.optional(),
  padding: AirUnitValueSchema.optional(),
  alignment: z.enum(["start", "center", "end", "stretch"]).optional(),
  justify: z.enum(["start", "center", "end", "space-between", "space-around"]).optional(),
  wrap: z.boolean().optional(),
  stagger: AirTimeValueSchema.optional(),
  columns: z.number().int().positive().optional(),
  children: z.array(AirContainerChildSchema),
}).strict();

export const AirNodeSchema = z.union([AirLeafNodeSchema, AirContainerNodeSchema, AirTransitionNodeSchema]);

export const AirTrackSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["video", "audio", "subtitle"]).optional(),
  opacity: z.number().min(0).max(1).optional(),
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

export const AirAudioConfigSchema = z.object({
  sampleRate: z.number().int().positive().optional(),
  channels: z.number().int().positive().optional(),
  masterVolume: z.number().min(0).max(2).optional(),
  normalize: z.union([
    z.boolean(),
    z.object({
      targetLufs: z.number().finite().optional(),
      truePeak: z.number().finite().optional(),
    }).strict(),
  ]).optional(),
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
  markers: z.record(z.string().min(1), AirTimeValueSchema).optional(),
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
export type AirContainerChild = z.infer<typeof AirContainerChildSchema>;
export type AirContainerNode = z.infer<typeof AirContainerNodeSchema>;
export type AirNode = z.infer<typeof AirNodeSchema>;
export type AirTrack = z.infer<typeof AirTrackSchema>;
export type AirOutputDescriptor = z.infer<typeof AirOutputDescriptorSchema>;
export type AirDocument = z.infer<typeof AirDocumentSchema>;

export function generateAirSchemaJson(): string {
  const schema = z.toJSONSchema(AirDocumentSchema, { target: "draft-2020-12" }) as Record<string, unknown>;
  schema.$id = "https://cinecode.dev/schemas/cinecode.air.schema.json";
  schema.title = "Cinecode Authoring IR v1";
  return JSON.stringify(schema, null, 2) + "\n";
}
