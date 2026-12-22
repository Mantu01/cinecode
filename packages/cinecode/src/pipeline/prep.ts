import type { RenderFormat } from "../core/types/index.js";
import type { VideoEncoding } from "../core/quality.js";
import { normalizeQuality, resolveVideoEncoding } from "../core/quality.js";
import {
  compositionConversion,
  resolveFrameWindow,
} from "../core/time/index.js";
import { validateComposition, compositionValidationError } from "../core/validation/index.js";
import { preflightText } from "../renderer/text/preflight.js";
import { createColorTransform, colorConfig, type ColorTransform } from "../renderer/color/profiles.js";
import { registerProjectFonts } from "../renderer/text/fonts.js";
import { recordDegradation } from "../errors/degradations.js";
import { createError, ErrorCode } from "../errors/codes.js";
import { outputPlanFor, resolveAudioPlan, resolveOutputPlan, STREAM_FORMATS, OUTPUT_PLANS } from "../core/output-plan.js";
import { ffmpegLayout } from "../audio/channels.js";
import { planMuxAudio, type MuxAudioPlan } from "../audio/muxer.js";
import { systemFonts, setSystemFonts } from "../renderer/text/font-fallback.js";
import { collectCompositionMediaDigests, collectTransitiveDependencies } from "./fingerprint.js";
import { computeCanonicalCacheIdentity, fingerprintFonts } from "./cache.js";
import { CINECODE_VERSION } from "../version.js";
import type { PluginRegistry } from "../plugin/registry.js";
import type { RenderOptions } from "./types.js";

export interface PreparedPipeline {
  readonly plan: ReturnType<typeof outputPlanFor>;
  readonly resolvedEncoding: VideoEncoding;
  readonly format: RenderFormat;
  readonly alpha: boolean;
  readonly muxPlan: MuxAudioPlan | null;
  readonly colorManagement: ReturnType<typeof colorConfig>;
  readonly colorTransform: ColorTransform | null;
  readonly renderConversion: ReturnType<typeof compositionConversion>;
  readonly frameWindow: ReturnType<typeof resolveFrameWindow>;
  readonly totalFrames: number;
  readonly effectiveFromFrame: number;
  readonly effectiveToFrame: number;
  readonly compositionHash: string;
  readonly outputIdentityHash: string;
  readonly canonicalCache: ReturnType<typeof computeCanonicalCacheIdentity>;
  readonly mediaDigests: ReadonlyMap<string, string>;
  readonly diskChunkCacheAllowed: boolean;
  readonly forceAudio: boolean;
  readonly noCache: boolean;
}

export async function preparePipeline(
  options: RenderOptions,
  registry: PluginRegistry,
): Promise<PreparedPipeline> {
  const {
    composition,
    seed,
    quality,
    encoding: encodingOption,
    format: requestedFormat,
    alpha: alphaOption,
    fromFrame,
    toFrame,
  } = options;
  let noCache = options.noCache;

  const fontResult = registerProjectFonts(options.fonts, {
    projectRoot: options.projectRoot ?? process.cwd(),
    mediaDir: options.mediaDir ?? "media",
  });
  if (fontResult.errors.length > 0) {
    const first = fontResult.errors[0]!;
    const error = createError(
      ErrorCode.CC3006,
      { family: first.family, missing: first.message || "font file unavailable" },
      { location: { file: first.path }, fixHint: "Fix the font entry path or use a supported .ttf/.otf/.ttc file inside the media root." },
    );
    error.message = first.message;
    throw error;
  }
  for (const warning of fontResult.warnings) {
    recordDegradation({
      code: ErrorCode.CC3006,
      what: "duplicate font family ignored",
      reason: warning.message,
      input: warning.path ?? warning.family,
      instead: "the first configured face for that family is used",
    });
  }

  const timelineValidation = validateComposition(composition);
  if (!timelineValidation.valid) {
    if (options.allowInvalidTimeline !== true) throw compositionValidationError(timelineValidation);
    recordDegradation({
      code: ErrorCode.CC1013,
      what: "render continued with fatal timeline validation issues",
      reason: timelineValidation.errors.map((issue) => `[${issue.code}] ${issue.message}`).join("; "),
      input: composition.name,
      instead: "frames were rendered from a composition that validate reports as invalid",
    });
  }

  if (options.deterministic === true) {
    setSystemFonts(false);
  }
  preflightText(composition, { strictFonts: options.deterministic === true || options.strictFonts === true });

  const plan = outputPlanFor(requestedFormat);
  const baseEncoding: VideoEncoding =
    encodingOption ??
    resolveVideoEncoding({
      render: options.deterministic === true ? { hardwareAcceleration: "off" } : undefined,
      quality: quality ? normalizeQuality(quality) : undefined,
      cacheDir: options.cacheDir,
      strict: options.strict,
    });
  const encoding: VideoEncoding = options.deterministic === true
    ? { ...baseEncoding, backend: "software" }
    : baseEncoding;
  const output = resolveOutputPlan({
    format: requestedFormat,
    alpha: alphaOption === true,
    codec: encodingOption && plan.codecs.length > 0 ? encoding.codec : undefined,
  });
  const format: RenderFormat = output.format;
  const alpha = output.alpha;
  const planPixFmt = alpha ? (output.plan.alphaPixFmt ?? output.plan.pixFmt) : output.plan.pixFmt;
  let resolvedEncoding: VideoEncoding = encodingOption
    ? (alpha && output.plan.alphaPixFmt ? { ...encoding, pixFmt: output.plan.alphaPixFmt } : encoding)
    : output.codec === undefined
      ? encoding
      : {
          ...encoding,
          codec: output.codec,
          ...(planPixFmt ? { pixFmt: planPixFmt } : {}),
        };

  if (encodingOption?.codec && resolvedEncoding.codec && encodingOption.codec !== resolvedEncoding.codec) {
    recordDegradation({
      code: ErrorCode.CC4004,
      what: "codec substitution",
      field: "codec",
      requested: encodingOption.codec,
      actual: resolvedEncoding.codec,
      reason: `codec "${encodingOption.codec}" substituted with "${resolvedEncoding.codec}" for format "${output.format}"`,
      input: composition.name,
      instead: `encoded with "${resolvedEncoding.codec}"`,
    });
  }
  if (options.bitDepth === 10) {
    const { bitDepthFmt } = await import("../formats/index.js");
    const targetPixFmt = bitDepthFmt(resolvedEncoding.codec, resolvedEncoding.pixFmt, 10, alpha);
    resolvedEncoding = { ...resolvedEncoding, pixFmt: targetPixFmt };
    if (resolvedEncoding.codec === "h264") {
      recordDegradation({
        code: ErrorCode.CC4004,
        what: "10-bit H.264 hardware decode compatibility warning",
        field: "bitDepth",
        requested: "h264 10-bit",
        actual: "high10",
        reason: "10-bit H.264 (High10) has limited hardware decoder support across devices",
        input: composition.name,
        instead: "encoded with High10; recommend h265 or av1 for broad 10-bit playback",
      });
    }
  }
  const requestedAudioChannels = composition.audio?.channels ?? 2;
  const hasAudioTracks = composition.rootTimeline.tracks.some((track) => track.kind === "audio");
  const forceAudio = options.forceAudio === true || (options as { withAudio?: boolean }).withAudio === true;
  const audioPlan = resolveAudioPlan(format, options.audioCodec);
  if ((forceAudio || options.audioCodec !== undefined) && audioPlan === null && plan.strategy !== "audio") {
    throw createError(ErrorCode.CC1008, {
      format: requestedFormat ?? "mp4",
      supported: STREAM_FORMATS.filter((f) => OUTPUT_PLANS[f].audio !== undefined).join(", "),
      reason: `format "${requestedFormat ?? "mp4"}" does not support audio`,
    });
  }
  const muxPlan: MuxAudioPlan | null =
    audioPlan !== null && (hasAudioTracks || forceAudio)
      ? planMuxAudio({
          audioCodec: options.audioCodec ?? audioPlan.defaultCodec,
          audioBitrateKbps: options.audioBitrateKbps,
          pcmBitDepth: options.pcmBitDepth,
          audioChannels: requestedAudioChannels,
          channelLayout:
            requestedAudioChannels === 2
              ? audioPlan.layout
              : ffmpegLayout(requestedAudioChannels),
          containerFormat:
            plan.container === "mp4" || plan.container === "webm" || plan.container === "mov" || plan.container === "matroska" || plan.container === "avi"
              ? plan.container
              : undefined,
        })
      : null;
  if (audioPlan === null && hasAudioTracks && plan.strategy !== "audio" && plan.strategy !== "story") {
    recordDegradation({
      code: ErrorCode.CC4005,
      what: "audio tracks ignored by this output format",
      reason: format + " output has no audio stream",
      input: composition.name,
      instead: "the render continues without audio",
    });
  }

  const colorManagement = colorConfig(options.colorManagement);
  const colorTransform = colorManagement.enabled
    ? createColorTransform(colorManagement.workingSpaceName, colorManagement.outputColorSpace)
    : null;
  const renderConversion = compositionConversion(composition);
  const rawFrameWindow = resolveFrameWindow(composition, fromFrame, toFrame);
  const clampedTo =
    plan.strategy === "document" && options.maxPages !== undefined && options.maxPages >= 1
      ? Math.min(rawFrameWindow.to, rawFrameWindow.from + Math.floor(options.maxPages) - 1)
      : rawFrameWindow.to;
  const clampedTotalFrames =
    rawFrameWindow.totalFrames === 0 ? 0 : Math.max(1, clampedTo - rawFrameWindow.from + 1);
  const frameWindow = {
    ...rawFrameWindow,
    to: clampedTo,
    totalFrames: clampedTotalFrames,
  };
  const [fontIdentity, depSnapshot, mediaDigestResult] = await Promise.all([
    fingerprintFonts(fontResult.fonts),
    collectTransitiveDependencies({
      entryPaths: [options.entryPath, options.configPath].filter((p): p is string => Boolean(p)),
      composition,
      pluginSources: options.pluginSources ?? registry.getAll().map((entry) => entry.source),
      projectRoot: options.projectRoot,
    }),
    collectCompositionMediaDigests({
      composition,
      fonts: options.fonts,
      projectRoot: options.projectRoot,
      mediaDir: options.mediaDir,
    }),
  ]);
  let ffmpegChecksum: string | undefined;
  try {
    const { resolveBinary, probeFfmpegCapabilities } = await import("../binary/resolver.js");
    const ffmpegPath = options.binaries?.ffmpegPath ?? resolveBinary("ffmpeg").path;
    ffmpegChecksum = probeFfmpegCapabilities(ffmpegPath, { cacheDir: options.cacheDir }).sha256;
  } catch {
    // Note: handled: ffmpeg absence or non-video renders omit ffmpeg checksum cleanly
  }
  const useSystemFonts = options.deterministic === true ? false : (options.useSystemFonts ?? systemFonts());
  const canonicalCache = computeCanonicalCacheIdentity({
    composition,
    seed,
    encoding: resolvedEncoding,
    frameWindow: { from: frameWindow.from, to: frameWindow.to },
    tempo: composition.tempo,
    colorSpace: colorManagement.workingColorSpace,
    colorManagement: {
      enabled: colorManagement.enabled,
      working: colorManagement.workingSpaceName,
      output: colorManagement.outputColorSpace,
    },
    pixelRatio: 1,
    alpha,
    plugins: registry.getAll().map((entry) => ({
      name: entry.plugin.manifest.name,
      version: entry.plugin.manifest.version,
      options: entry.options,
    })),
    fonts: fontIdentity,
    frameworkVersion: CINECODE_VERSION,
    ffmpegChecksum,
    textRendererMode: useSystemFonts ? "system" : "portable",
    plannerFlags: { planner: options.planner ?? "direct", strictFonts: options.strictFonts === true },
    assetsHash: mediaDigestResult.assetsHash,
    dependencyHash: depSnapshot.dependencyHash,
    format,
    codec: resolvedEncoding.codec,
    crf: resolvedEncoding.crf,
    bitrateKbps: options.bitrateKbps,
    precision: options.precision,
    dither: options.dither,
    motionBlur: options.motionBlur,
    bitDepth: options.bitDepth,
    useSystemFonts,
    burnSubtitles: options.burnSubtitles,
    frameErrorPolicy: options.frameErrorPolicy,
    content: options.content,
    forceCache: options.forceCache,
    entryPath: options.entryPath,
    entryContent: options.entryContent,
  });
  if (canonicalCache.bypassCache && options.resume !== true) {
    noCache = true;
  }
  const compositionHash = canonicalCache.frameIdentityHash;
  const outputIdentityHash = canonicalCache.identityHash;
  const totalFrames = frameWindow.totalFrames;

  return {
    plan,
    resolvedEncoding,
    format,
    alpha,
    muxPlan,
    colorManagement,
    colorTransform,
    renderConversion,
    frameWindow,
    totalFrames,
    effectiveFromFrame: frameWindow.from,
    effectiveToFrame: frameWindow.to,
    compositionHash,
    outputIdentityHash,
    canonicalCache,
    mediaDigests: mediaDigestResult.digests,
    diskChunkCacheAllowed: canonicalCache.diskChunkCacheAllowed,
    forceAudio,
    noCache,
  };
}
