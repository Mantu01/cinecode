import { z } from "zod";

export const AirTimeValueSchema = z.union([z.number().nonnegative().finite(), z.string().min(1)]);
export const AirUnitValueSchema = z.union([z.number().finite(), z.string().min(1)]);

export const AirPositionSchema = z.object({
  x: AirUnitValueSchema,
  y: AirUnitValueSchema,
}).strict();

export const AirGradientStopSchema = z.object({
  color: z.string().min(1),
  offset: z.number().min(0).max(1),
}).strict();

export const AirPaintSchema = z.union([
  z.string().min(1),
  z.object({ type: z.literal("solid"), color: z.string().min(1) }).strict(),
  z.object({
    type: z.literal("linear"),
    angle: z.number().finite(),
    stops: z.array(AirGradientStopSchema).min(1),
  }).strict(),
  z.object({
    type: z.literal("radial"),
    center: z.object({ x: z.number().finite(), y: z.number().finite() }).strict().optional(),
    radius: z.number().nonnegative().optional(),
    stops: z.array(AirGradientStopSchema).min(1),
  }).strict(),
  z.object({
    type: z.literal("conic"),
    center: z.object({ x: z.number().finite(), y: z.number().finite() }).strict().optional(),
    angle: z.number().finite(),
    stops: z.array(AirGradientStopSchema).min(1),
  }).strict(),
]);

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
  keyframes: z.lazy(() => AirKeyframeMapSchema).optional(),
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
  kind: z.enum(["alpha", "luminance", "alpha-inverted", "luma", "luma-inverted"]),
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

export const AirKeyframeSpecSchema = z.object({
  at: AirTimeValueSchema,
  value: z.unknown(),
  easing: z.string().min(1).optional(),
}).strict();

export const AirKeyframeMapSchema = z.record(z.string().min(1), z.array(AirKeyframeSpecSchema).min(1));

export const AirTransformSchema = z.object({
  x: z.number().finite().optional(),
  y: z.number().finite().optional(),
  z: z.number().finite().optional(),
  scaleX: z.number().finite().optional(),
  scaleY: z.number().finite().optional(),
  scaleZ: z.number().finite().optional(),
  rotation: z.number().finite().optional(),
  rotateX: z.number().finite().optional(),
  rotateY: z.number().finite().optional(),
  rotateZ: z.number().finite().optional(),
  perspective: z.number().positive().finite().optional(),
  anchor: AirAnchorSchema.optional(),
  pivot: z.object({ x: z.number().finite(), y: z.number().finite() }).strict().optional(),
  pivotUnit: z.enum(["px", "percent"]).optional(),
  skewX: z.number().finite().optional(),
  skewY: z.number().finite().optional(),
}).strict();

export const BaseNodeProps = {
  id: z.string().min(1).optional(),
  parentId: z.string().min(1).optional(),
  attachBone: z.string().min(1).optional(),
  zIndex: z.number().finite().optional(),
  staticCache: z.boolean().optional(),
  cacheStrategy: z.enum(["static-part", "dynamic"]).optional(),
  at: AirTimeValueSchema.optional(),
  for: AirTimeValueSchema.optional(),
  after: z.string().min(1).optional(),
  during: AirDuringSchema.optional(),
  start: AirTimeValueSchema.optional(),
  duration: AirTimeValueSchema.optional(),
  loop: z.union([z.boolean(), z.literal("pingpong")]).optional(),
  hold: z.boolean().optional(),
  marker: z.string().min(1).optional(),
  opacity: z.number().min(0).max(1).optional(),
  position: AirPositionSchema.optional(),
  anchor: AirAnchorSchema.optional(),
  margin: AirUnitValueSchema.optional(),
  flex: z.number().nonnegative().optional(),
  scale: z.number().positive().optional(),
  rotation: z.number().finite().optional(),
  z: z.number().finite().optional(),
  rotateX: z.number().finite().optional(),
  rotateY: z.number().finite().optional(),
  rotateZ: z.number().finite().optional(),
  scaleZ: z.number().finite().optional(),
  perspective: z.number().positive().finite().optional(),
  angle: z.string().min(1).optional(),
  pivot: z.object({ x: z.number().finite(), y: z.number().finite() }).strict().optional(),
  pivotUnit: z.enum(["px", "percent"]).optional(),
  skewX: z.number().finite().optional(),
  skewY: z.number().finite().optional(),
  transform: AirTransformSchema.optional(),
  blend: AirBlendModeSchema.optional(),
  blendMode: AirBlendModeSchema.optional(),
  mask: AirMaskSchema.optional(),
  matte: AirMatteSchema.optional(),
  effects: z.array(AirEffectRefSchema).optional(),
  keyframes: AirKeyframeMapSchema.optional(),
  timeRemap: z.array(AirKeyframeSpecSchema).min(1).optional(),
  timeStep: z.number().int().min(1).optional(),
  holdFrames: z.number().int().min(1).optional(),
  timeScale: z.number().positive().finite().optional(),
  muted: z.boolean().optional(),
  depth: z.number().finite().optional(),
  parallax: z.union([
    z.number().finite(),
    z.object({ x: z.number().finite(), y: z.number().finite() }).strict(),
  ]).optional(),
  motionBlur: z.boolean().optional(),
  motionRef: z.string().min(1).optional(),
  characterRef: z.string().min(1).optional(),
  transitionIn: AirTransitionMarkerSchema.optional(),
  transitionOut: AirTransitionMarkerSchema.optional(),
};

export const AirRigBoneSchema = z.object({
  name: z.string().min(1),
  parent: z.string().min(1).nullable(),
  length: z.number().nonnegative().finite(),
  angle: z.number().finite(),
  minAngle: z.number().finite().optional(),
  maxAngle: z.number().finite().optional(),
  offset: z.object({ x: z.number().finite(), y: z.number().finite() }).strict().optional(),
  zIndex: z.number().finite().optional(),
}).strict();

export const AirCameraDofSchema = z.object({
  focusDepth: z.number().finite().optional(),
  aperture: z.number().nonnegative().finite().optional(),
  maxBlur: z.number().nonnegative().finite().optional(),
}).strict();
