import { isAbsolute, resolve } from "node:path";
import type {
  Composition,
  FontEntry,
  QualitySetting,
  RenderFormat,
  VideoCodec,
} from "../core/types/index.js";
import type { AirDocument } from "../ir/index.js";
import { createError, ErrorCode } from "../errors/index.js";
import { resolveRenderParameters } from "../cli/resolve/precedence.js";
import { assertRenderableFormat } from "../cli/gate/format-preflight.js";
import { resolveOutputPath, startCompositionRender } from "../cli/shared/shared.js";
import { outputPlanFor } from "../core/output-plan.js";
import { resolveVideoEncoding } from "../core/quality.js";
import type { RenderJob, RenderResult } from "../pipeline/pipeline-types.js";
import { resolveRenderApiTarget } from "./render-input.js";

const VALID_QUALITIES = new Set<string>([
  "draft",
  "preview",
  "medium",
  "final",
  "lossless",
  "low",
  "high",
]);

export interface RenderApiOptions {
  readonly entry?: string;
  readonly file?: string;
  /** Composition id string, or an in-memory `Composition` object. */
  readonly composition?: string | Composition;
  /** In-memory compiled AIR document to render directly without an entry file. */
  readonly air?: AirDocument;
  /** In-memory `Composition` or `AirDocument` input (alias for `composition`/`air`). */
  readonly input?: Composition | AirDocument;
  readonly timeline?: string;
  readonly scene?: string;
  readonly preview?: boolean;
  readonly fps?: number;
  readonly resolution?: { readonly width: number; readonly height: number };
  readonly out?: string;
  /** Output file path (alias for `out`). */
  readonly output?: string;
  readonly from?: string | number;
  readonly to?: string | number;
  readonly concurrency?: number | "auto";
  readonly noCache?: boolean;
  readonly fresh?: boolean;
  readonly overwrite?: boolean;
  readonly seed?: number;
  readonly cacheDir?: string;
  /** Override render quality; supersedes config and preview flag. */
  readonly quality?: QualitySetting;
  /** Compression quality (1-100) for lossy still image formats (jpg, webp, avif). */
  readonly stillQuality?: number;
  /** Maximum pages to emit for document outputs (pdf). */
  readonly maxPages?: number;
  readonly format?: RenderFormat;
  readonly codec?: VideoCodec;
  /** Chunk size in frames for worker parallelism. */
  readonly chunkSize?: number;
  /** Render memory budget in MiB (frames queued + chunks in flight). */
  readonly memoryBudgetMb?: number;
  /** Configured fonts registered in every render process before drawing. */
  readonly fonts?: readonly FontEntry[];
  /** Project root; defaults to the configured/discovered project. */
  readonly root?: string;
  readonly config?: string;
  readonly cwd?: string;
  readonly projectRoot?: string;
  readonly mediaDir?: string;
  readonly strict?: boolean;
  readonly allowInvalid?: boolean;
}

export interface RenderApiArtifact {
  readonly kind: string;
  readonly path: string;
  readonly units?: number;
  readonly unit?: string;
}

export interface RenderApiSelection {
  readonly id: string;
  readonly kind: string;
  readonly name?: string;
}

export interface RenderApiResult extends RenderResult {
  readonly artifact: RenderApiArtifact;
  readonly selection: RenderApiSelection;
}

export interface TypedRenderJob extends Omit<RenderJob, "promise"> {
  readonly promise: Promise<RenderApiResult>;
}

/**
 * Programmatically compiles and renders a composition, timeline, or project entry.
 *
 * @example
 * ```ts
 * import { render } from "cinecode/api";
 * const job = await render({ entry: "./main.ts", out: "./output/out.mp4" });
 * const result = await job.promise;
 * ```
 */
export async function render(options: RenderApiOptions): Promise<TypedRenderJob> {
  if (options.quality !== undefined && !VALID_QUALITIES.has(options.quality)) {
    throw createError(ErrorCode.CC1012, {
      key: "quality",
      value: String(options.quality),
      allowed: Array.from(VALID_QUALITIES).join(", "),
      reason: `Invalid quality level: "${options.quality}"`,
    });
  }

  const resolved = await resolveRenderApiTarget(options);
  const { target, root, configPath, manifestPath, mode, config, roots, explicit } = resolved;
  const rawOut = options.out ?? options.output;
  const primaryOutput = target.outputs?.[0];

  const { parameters, preset } = resolveRenderParameters({
    flags: {
      fps: options.fps,
      width: options.resolution?.width,
      height: options.resolution?.height,
      out: rawOut ?? primaryOutput?.path,
      from: options.from,
      to: options.to,
      concurrency: options.concurrency,
      memoryBudget: options.memoryBudgetMb,
      preview: options.preview,
      quality: options.quality ?? primaryOutput?.quality,
      format: options.format ?? primaryOutput?.format,
      codec: options.codec,
      crf: primaryOutput?.crf,
      overwrite: options.overwrite,
    },
    selection: {
      name: target.name,
      width: target.width,
      height: target.height,
      fps: target.fps,
      duration: target.duration,
      workArea: target.workArea,
    },
    project: {
      root,
      configPath,
      manifestPath,
      config,
      mode,
      selection: `composition ${target.name}`,
      roots,
    },
    explicit,
  });

  assertRenderableFormat({
    command: "render",
    format: parameters.format.value,
    fromFrame: parameters.frameWindow.value.from,
    toFrame: parameters.frameWindow.value.to,
    preset: preset?.id,
  });

  const plan = outputPlanFor(parameters.format.value);
  const chosenOut = rawOut ?? primaryOutput?.path;
  const targetOutputPath = chosenOut
    ? (isAbsolute(chosenOut) ? chosenOut : resolve(root, chosenOut))
    : parameters.outputPath.value;
  const outputPath = await resolveOutputPath(targetOutputPath, options.overwrite ?? false);

  const resolvedComposition: Composition = {
    ...target,
    width: parameters.width.value,
    height: parameters.height.value,
    fps: parameters.fps.value,
  };

  const job = startCompositionRender({
    composition: resolvedComposition,
    outputPath,
    cacheDir: roots.cache,
    config,
    seed: options.seed ?? 0,
    concurrency: parameters.concurrency.value,
    chunkSize: options.chunkSize ?? parameters.chunkSize.value,
    memoryBudgetMb: options.memoryBudgetMb ?? parameters.memoryBudgetMb.value,
    overwrite: options.overwrite ?? false,
    fresh: options.fresh ?? false,
    noCache: options.noCache ?? false,
    stillQuality: options.stillQuality,
    maxPages: options.maxPages,
    encoding: {
      ...resolveVideoEncoding({
        render: {
          ...config.render,
          codec: parameters.codec.value,
          crf: parameters.crf.value,
          hardwareAcceleration: parameters.hardwareAcceleration.value,
        },
        quality: parameters.quality.value,
        cacheDir: roots.cache,
      }),
    },
    format: parameters.format.value,
    content: config.render?.content,
    fromFrame: parameters.frameWindow.value.from,
    toFrame: parameters.frameWindow.value.to,
    twoPass: parameters.twoPass.value,
    alpha: parameters.alpha.value,
    bitrateKbps: parameters.bitrate.value ? parseInt(parameters.bitrate.value, 10) : undefined,
    colorManagement: parameters.colorManagement.value,
    allowInvalidTimeline: options.allowInvalid === true,
    fonts: options.fonts ?? config.fonts,
    projectRoot: root,
    mediaDir: options.mediaDir ?? config.mediaDir ?? "media",
    strictFonts: options.strict === true,
    strict: options.strict === true,
  });

  const enhancedPromise: Promise<RenderApiResult> = job.promise.then((res) => {
    return {
      ...res,
      artifact: {
        kind: plan.strategy === "sequence" ? "sequence" : "video",
        path: res.outputPath,
        units: Math.max(1, Math.round(res.duration * parameters.fps.value)),
        unit: "frames",
      },
      selection: {
        id: target.name,
        kind: "composition",
        name: target.name,
      },
    };
  });

  return {
    ...job,
    promise: enhancedPromise,
  };
}

/**
 * Convenience wrapper around {@link render} that awaits completion directly.
 *
 * @example
 * ```ts
 * import { renderSync } from "cinecode/api";
 * const result = await renderSync({ input: composition, output: "out.mp4" });
 * ```
 */
export async function renderSync(options: RenderApiOptions): Promise<RenderApiResult> {
  const job = await render(options);
  return job.promise;
}
