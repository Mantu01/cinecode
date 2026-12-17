import { z } from "zod";
import { ALL_AUDIO_CODECS, ALL_VIDEO_CODECS, OUTPUT_FORMATS } from "../core/output-formats.js";
import { idRule } from "../manifest/ids.js";

export const HexColorSchema = z.string().regex(/^#([A-Fa-f0-9]{3}|[A-Fa-f0-9]{6}|[A-Fa-f0-9]{8})$/, "Must be a hex color such as #ffffff");
export const VideoCodecSchema = z.enum(ALL_VIDEO_CODECS);
export const RenderFormatSchema = z.enum(OUTPUT_FORMATS);
export const QualitySettingSchema = z.enum(["draft", "preview", "medium", "final", "lossless", "low", "high"]);
export const AudioChannelsSchema = z.union([z.literal(1), z.literal(2), z.literal(6)]);
export const ImageFormatSchema = z.enum(["png", "jpg", "webp", "avif"]);
export const AudioCodecSchema = z.enum(ALL_AUDIO_CODECS as unknown as [string, ...string[]]);

export interface ZodValidationIssue {
  readonly path: string;
  readonly message: string;
  readonly code: string;
  readonly expected?: string;
  readonly received?: unknown;
  readonly keys?: readonly string[];
}

export interface ZodValidationResult {
  valid: boolean;
  errors: ZodValidationIssue[];
}

function expectedOf(issue: z.core.$ZodIssue): string | undefined {
  if (issue.code === "invalid_type") return String(issue.expected);
  if (issue.code === "invalid_value") return issue.values.map((value) => JSON.stringify(value)).join(" | ");
  if (issue.code === "too_small") return `${issue.origin} >= ${String(issue.minimum)}`;
  if (issue.code === "too_big") return `${issue.origin} <= ${String(issue.maximum)}`;
  if (issue.code === "unrecognized_keys") return "a known config key";
  if (issue.code === "invalid_format") return issue.format;
  return undefined;
}

function receivedOf(issue: z.core.$ZodIssue): unknown {
  if (
    issue.code === "invalid_type" ||
    issue.code === "invalid_value" ||
    issue.code === "too_small" ||
    issue.code === "too_big" ||
    issue.code === "invalid_format"
  ) {
    return issue.input;
  }
  return undefined;
}

function flattenUnionIssues(issues: readonly z.core.$ZodIssue[], prefix: PropertyKey[] = []): z.core.$ZodIssue[] {
  return issues.flatMap((issue) => {
    const path = [...prefix, ...issue.path];
    const nested = (issue as { errors?: z.core.$ZodIssue[][] }).errors;
    return issue.code === "invalid_union" && nested ? flattenUnionIssues(nested.flat(), path) : [{ ...issue, path }];
  });
}

export function toValidationResult(result: z.ZodSafeParseResult<unknown>): ZodValidationResult {
  if (result.success) return { valid: true, errors: [] };
  return {
    valid: false,
    errors: flattenUnionIssues(result.error.issues).map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
      code: issue.code,
      expected: expectedOf(issue),
      received: receivedOf(issue),
      keys: issue.code === "unrecognized_keys" ? issue.keys : undefined,
    })),
  };
}

export const ManifestDurationSchema = z.union([z.number().finite().positive(), z.string().min(1)]);
export const ManifestDimensionSchema = z.number().int().min(2).max(16384);
export const ManifestFpsSchema = z.number().positive().max(120);

const ManifestEntryBaseSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).optional(),
  file: z.string().min(1).optional(),
}).strict();

export const ManifestImageEntrySchema = ManifestEntryBaseSchema.extend({
  width: ManifestDimensionSchema.optional(),
  height: ManifestDimensionSchema.optional(),
  format: ImageFormatSchema.optional(),
  quality: z.number().int().min(1).max(100).optional(),
  scaleFactor: z.number().positive().optional(),
  background: HexColorSchema.describe("Painted behind all clips for formats without alpha; ignored when the output keeps alpha").optional(),
  seed: z.number().optional(),
})
  .strict()
  .superRefine((entry, ctx) => {
    if (!entry.file) {
      ctx.addIssue({
        code: "custom",
        path: ["file"],
        message: `image "${entry.id}" declares no source; accepted source: "file"`,
      });
    }
  });

export const ManifestAudioEntrySchema = ManifestEntryBaseSchema.extend({
  src: z.string().min(1).optional(),
  sampleRate: z.number().int().positive().optional(),
  channels: AudioChannelsSchema.optional(),
  /** Linear gain: 0 silent, 1 unity, up to 4 (+12 dB). */
  gain: z.number().finite().min(0).max(4).optional(),
  duration: ManifestDurationSchema.optional(),
})
  .strict()
  .superRefine((entry, ctx) => {
    const sources = [entry.file, entry.src].filter((value) => value !== undefined).length;
    if (sources === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["file"],
        message: `audio "${entry.id}" declares no source; accepted sources: "file" or "src"`,
      });
    } else if (sources === 2) {
      ctx.addIssue({
        code: "custom",
        path: ["file"],
        message: `audio "${entry.id}" declares both "file" and "src"; keep exactly one source`,
      });
    }
  });

const ManifestVisualEntrySchema = ManifestEntryBaseSchema.extend({
  duration: ManifestDurationSchema.optional(),
  /** Accept a declared duration shorter than the content and report the dropped frames. */
  truncate: z.boolean().optional(),
  width: ManifestDimensionSchema.optional(),
  height: ManifestDimensionSchema.optional(),
  fps: ManifestFpsSchema.optional(),
  background: HexColorSchema.describe("Painted behind all clips for formats without alpha; ignored when the output keeps alpha").optional(),
}).strict();

export const ManifestSceneEntrySchema = ManifestVisualEntrySchema.extend({
  characterRefs: z.array(z.string().min(1)).optional(),
  motionRefs: z.array(z.string().min(1)).optional(),
}).strict().superRefine((entry, ctx) => {
  if (!entry.file) {
    ctx.addIssue({
      code: "custom",
      path: ["file"],
      message: `scene "${entry.id}" declares no source; accepted source: "file"`,
    });
  }
});

export const ManifestTimelineEntrySchema = ManifestVisualEntrySchema.extend({
  format: RenderFormatSchema.optional(),
  codec: VideoCodecSchema.optional(),
  quality: QualitySettingSchema.optional(),
  sceneRefs: z.array(z.string().min(1)).optional(),
  audioRef: z.array(z.string().min(1)).optional(),
  characterRefs: z.array(z.string().min(1)).optional(),
  motionRefs: z.array(z.string().min(1)).optional(),
})
  .strict()
  .superRefine((entry, ctx) => {
    const hasFile = entry.file !== undefined;
    const hasRefs = (entry.sceneRefs?.length ?? 0) > 0;
    if (hasFile && hasRefs) {
      ctx.addIssue({
        code: "custom",
        path: ["sceneRefs"],
        message: `timeline "${entry.id}" declares both "file" and "sceneRefs"; remove either "file" or "sceneRefs"`,
      });
    } else if (!hasFile && !hasRefs) {
      ctx.addIssue({
        code: "custom",
        path: ["file"],
        message: `timeline "${entry.id}" declares no source; accepted sources: "file" or "sceneRefs"`,
      });
    }
  });

export const ManifestCharacterEntrySchema = ManifestEntryBaseSchema.extend({
  componentId: z.string().min(1).optional(),
  rigRoot: z.string().min(1).optional(),
  mouthVisemes: z.union([
    z.array(z.string().min(1)),
    z.record(z.string(), z.string().min(1)),
  ]).optional(),
  assetTags: z.array(z.string().min(1)).optional(),
  motionRefs: z.array(z.string().min(1)).optional(),
  props: z.record(z.string(), z.unknown()).optional(),
}).strict();

export const ManifestMotionEntrySchema = ManifestEntryBaseSchema.extend({
  preset: z.string().min(1).optional(),
  transform: z.record(z.string(), z.unknown()).optional(),
  effects: z.array(z.record(z.string(), z.unknown())).optional(),
  keyframes: z.record(z.string(), z.unknown()).optional(),
  duration: ManifestDurationSchema.optional(),
  easing: z.string().min(1).optional(),
  props: z.record(z.string(), z.unknown()).optional(),
}).strict();

export const ManifestReservedEntrySchema = ManifestCharacterEntrySchema;

export const ManifestSchema = z
  .object({
    kind: z.literal("main").optional(),
    images: z.array(ManifestImageEntrySchema).optional(),
    audio: z.array(ManifestAudioEntrySchema).optional(),
    scenes: z.array(ManifestSceneEntrySchema).optional(),
    timelines: z.array(ManifestTimelineEntrySchema).optional(),
    characters: z.array(ManifestCharacterEntrySchema).optional(),
    motions: z.array(ManifestMotionEntrySchema).optional(),
  })
  .strict()
  .superRefine((manifest, ctx) => {
    const seen = new Map<string, { collection: string; index: number; id: string }>();
    for (const collection of ["images", "audio", "scenes", "timelines", "characters", "motions"] as const) {
      (manifest[collection] ?? []).forEach((entry, index) => {
        const rule = idRule(entry.id);
        if (rule) {
          ctx.addIssue({
            code: "custom",
            path: [collection, index, "id"],
            message: `${collection} "${entry.id}" is not a filesystem-safe id: ${rule}`,
          });
        }
        const key = entry.id.toLowerCase();
        if (seen.has(key)) {
          const prev = seen.get(key)!;
          ctx.addIssue({
            code: "custom",
            path: [collection, index, "id"],
            message: `duplicate id "${entry.id}" declared in ${prev.collection}[${prev.index}] and ${collection}[${index}] (ids are compared case-insensitively)`,
          });
        } else {
          seen.set(key, { collection, index, id: entry.id });
        }
      });
    }
  });

function vectorImageIssues(manifest: unknown): ZodValidationIssue[] {
  const images = (manifest as { images?: unknown } | null)?.images;
  if (!Array.isArray(images)) return [];
  return images.flatMap((entry, index) => {
    if (!entry || typeof entry !== "object") return [];
    const value = entry as { id?: unknown; format?: unknown };
    if (value.format !== "svg") return [];
    return [{
      path: `images.${index}.format`,
      code: "custom",
      message: `image "${String(value.id)}" requests vector format "svg"; image output is raster only. Use \`cinecode still --format svg\` to write vector frames.`,
    }];
  });
}

export function validateManifestShape(manifest: unknown): ZodValidationResult {
  const result = toValidationResult(ManifestSchema.safeParse(manifest));
  const vector = vectorImageIssues(manifest);
  if (vector.length === 0) return result;
  const claimed = new Set(vector.map((issue) => issue.path));
  return { valid: false, errors: [...result.errors.filter((issue) => !claimed.has(issue.path)), ...vector] };
}
