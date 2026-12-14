import { createHash } from "node:crypto";
import { recordDegradation } from "../errors/degradations.js";
import { CINECODE_VERSION } from "../version.js";
import { CACHE_FORMAT_VERSION } from "../contracts.js";
import { normalizeTextLineEndings } from "../shared/path-guard.js";
import {
  fingerprintFonts,
  fingerprintMediaFile,
  type FontIdentitySource,
  type MediaFingerprint,
} from "./dependency-fingerprint.js";

import {
  canonicalize,
  canonicalJsonString,
  digestOf,
  findFunctionValuedProperty,
  summarizeForHash,
  type CanonicalState,
} from "./cache-canonical.js";

export {
  canonicalJsonString,
  findFunctionValuedProperty,
  fingerprintFonts,
  fingerprintMediaFile,
  type FontIdentitySource,
  type MediaFingerprint,
};

export const CACHE_FORMAT = CACHE_FORMAT_VERSION;

export function deriveCacheKey(value: unknown): string {
  const payload = typeof value === "string" ? value : canonicalJsonString(value);
  return createHash("sha256").update(payload).digest("hex");
}

export interface FrameCacheDescriptor {
  readonly compositionId: string;
  readonly compositionHash: string;
  readonly frameIndex: number;
  readonly media: readonly MediaFingerprint[];
  readonly clips: unknown;
  readonly effects: unknown;
  readonly seed: number;
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
  readonly workingColorSpace: string;
}

export interface CachePluginIdentity {
  readonly name: string;
  readonly version: string;
  readonly options?: unknown;
}

export interface CacheIdentityInputs {
  readonly composition: object;
  readonly seed?: number;
  readonly encoding?: unknown;
  readonly frameWindow?: { readonly from?: number; readonly to?: number };
  readonly tempo?: unknown;
  readonly colorSpace?: string;
  readonly colorManagement?: unknown;
  readonly pixelRatio?: number;
  readonly alpha?: boolean;
  readonly registry?: unknown;
  readonly plugins?: readonly CachePluginIdentity[];
  readonly fonts?: unknown;
  readonly frameworkVersion?: string;
  readonly ffmpegChecksum?: string;
  readonly canvasVersion?: string;
  readonly textRendererMode?: string;
  readonly plannerFlags?: unknown;
  readonly assetsHash?: string;
  readonly dependencyHash?: string;
  readonly format?: string;
  readonly codec?: string;
  readonly crf?: number;
  readonly bitrateKbps?: number;
  readonly precision?: string;
  readonly dither?: string;
  readonly motionBlur?: unknown;
  readonly bitDepth?: number;
  readonly useSystemFonts?: boolean;
  readonly burnSubtitles?: boolean;
  readonly frameErrorPolicy?: string;
  readonly content?: string;
  readonly forceCache?: boolean;
  readonly entryPath?: string;
  readonly entryContent?: string | Buffer;
}

export interface CacheIdentityResult {
  readonly identityHash: string;
  readonly frameIdentityHash: string;
  readonly bypassCache: boolean;
  readonly diskChunkCacheAllowed: boolean;
  readonly bypassReason?: string;
  readonly cacheFormat: number;
  readonly frameworkVersion: string;
  readonly identityInputs: Record<string, unknown>;
}

export function computeCanonicalCacheIdentity(inputs: CacheIdentityInputs): CacheIdentityResult {
  const frameworkVersion = inputs.frameworkVersion ?? CINECODE_VERSION;
  const compObj = inputs.composition as { readonly rootTimeline?: unknown } | undefined;
  const hasStructuralComposition = Boolean(compObj && compObj.rootTimeline !== undefined);
  const hasModuleIdentity = Boolean(
    inputs.entryPath || (inputs.dependencyHash && inputs.dependencyHash.length > 0) || hasStructuralComposition,
  );
  const state: CanonicalState = { opaque: [], ephemeral: [], moduleBacked: hasModuleIdentity };
  const composition = canonicalize(summarizeForHash(inputs.composition), "composition", state);

  const hasOpaque = state.opaque.length > 0;
  const hasEphemeral = state.ephemeral.length > 0;
  const diskChunkCacheAllowed = !hasEphemeral || inputs.forceCache === true;
  const bypassCache = !diskChunkCacheAllowed;
  const bypassReason = hasEphemeral
    ? `composition contains opaque function-valued property at ${state.ephemeral.join(", ")}`
    : undefined;
  if (bypassCache && bypassReason) {
    recordDegradation({
      code: "CC4008",
      what: "render cache bypassed",
      reason: bypassReason,
      input: state.ephemeral[0],
      instead: "cross-run disk frame reuse disabled; structural identity kept for in-run resume",
    });
  }

  const entryDigest = inputs.entryContent !== undefined
    ? createHash("sha256")
        .update(normalizeTextLineEndings(Buffer.isBuffer(inputs.entryContent) ? inputs.entryContent.toString("utf8") : inputs.entryContent), "utf8")
        .digest("hex")
    : "";

  const identityPayload = {
    cacheFormat: CACHE_FORMAT,
    composition,
    seed: inputs.seed ?? 0,
    encoding: inputs.encoding ?? null,
    frameWindow: inputs.frameWindow ?? null,
    tempo: inputs.tempo ?? null,
    colorSpace: inputs.colorSpace ?? "srgb",
    colorManagement: inputs.colorManagement ?? null,
    pixelRatio: inputs.pixelRatio ?? 1,
    alpha: inputs.alpha ?? false,
    plugins: inputs.plugins ?? inputs.registry ?? null,
    fonts: inputs.fonts ?? null,
    frameworkVersion,
    ffmpegChecksum: inputs.ffmpegChecksum ?? null,
    canvasVersion: inputs.canvasVersion ?? null,
    textRendererMode: inputs.textRendererMode ?? null,
    plannerFlags: inputs.plannerFlags ?? null,
    assetsHash: inputs.assetsHash ?? null,
    dependencyHash: inputs.dependencyHash ?? null,
    format: inputs.format ?? null,
    codec: inputs.codec ?? null,
    crf: inputs.crf ?? null,
    bitrateKbps: inputs.bitrateKbps ?? null,
    precision: inputs.precision ?? null,
    dither: inputs.dither ?? null,
    motionBlur: inputs.motionBlur ?? null,
    bitDepth: inputs.bitDepth ?? null,
    useSystemFonts: inputs.useSystemFonts ?? null,
    burnSubtitles: inputs.burnSubtitles ?? null,
    frameErrorPolicy: inputs.frameErrorPolicy ?? null,
    content: inputs.content ?? null,
    entryDigest,
  };

  const framePayload = {
    cacheFormat: CACHE_FORMAT,
    composition,
    seed: inputs.seed ?? 0,
    frameWindow: inputs.frameWindow ?? null,
    tempo: inputs.tempo ?? null,
    colorSpace: inputs.colorSpace ?? "srgb",
    colorManagement: inputs.colorManagement ?? null,
    pixelRatio: inputs.pixelRatio ?? 1,
    alpha: inputs.alpha ?? false,
    plugins: inputs.plugins ?? inputs.registry ?? null,
    fonts: inputs.fonts ?? null,
    frameworkVersion,
    canvasVersion: inputs.canvasVersion ?? null,
    textRendererMode: inputs.textRendererMode ?? null,
    plannerFlags: inputs.plannerFlags ?? null,
    assetsHash: inputs.assetsHash ?? null,
    dependencyHash: inputs.dependencyHash ?? null,
    precision: inputs.precision ?? null,
    dither: inputs.dither ?? null,
    motionBlur: inputs.motionBlur ?? null,
    bitDepth: inputs.bitDepth ?? null,
    useSystemFonts: inputs.useSystemFonts ?? null,
    burnSubtitles: inputs.burnSubtitles ?? null,
    frameErrorPolicy: inputs.frameErrorPolicy ?? null,
    content: inputs.content ?? null,
  };

  const frameIdentityHash = createHash("sha256")
    .update(canonicalJsonString(framePayload))
    .digest("hex")
    .slice(0, 32);

  const identityHash = createHash("sha256")
    .update(canonicalJsonString(identityPayload))
    .digest("hex")
    .slice(0, 32);

  return {
    identityHash,
    frameIdentityHash,
    bypassCache,
    diskChunkCacheAllowed,
    ...(bypassReason ? { bypassReason } : {}),
    cacheFormat: CACHE_FORMAT,
    frameworkVersion,
    identityInputs: {
      cacheFormat: CACHE_FORMAT,
      frameworkVersion,
      entryDigest: entryDigest === "" ? "none" : digestOf(entryDigest),
      dependencyHash: inputs.dependencyHash ? digestOf(inputs.dependencyHash) : "none",
      assetsHash: inputs.assetsHash ? digestOf(inputs.assetsHash) : "none",
      composition: digestOf(identityPayload.composition),
      seed: identityPayload.seed,
      encoding: digestOf(identityPayload.encoding),
      frameWindow: digestOf(identityPayload.frameWindow),
      tempo: digestOf(identityPayload.tempo),
      colorSpace: identityPayload.colorSpace,
      colorManagement: digestOf(identityPayload.colorManagement),
      pixelRatio: identityPayload.pixelRatio,
      alpha: identityPayload.alpha,
      plugins: digestOf(identityPayload.plugins),
      fonts: digestOf(identityPayload.fonts),
      ...(hasOpaque ? { opaque: state.opaque } : {}),
    },
  };
}

export function computeDescriptorHash(descriptor: FrameCacheDescriptor): string {
  return deriveCacheKey(descriptor);
}

export function createFrameCacheDescriptor(input: {
  readonly compositionId: string;
  readonly compositionHash: string;
  readonly frameIndex: number;
  readonly media?: readonly MediaFingerprint[];
  readonly clips?: unknown;
  readonly effects?: unknown;
  readonly seed: number;
  readonly width: number;
  readonly height: number;
  readonly pixelRatio?: number;
  readonly workingColorSpace?: string;
}): FrameCacheDescriptor {
  return {
    compositionId: input.compositionId,
    compositionHash: input.compositionHash,
    frameIndex: input.frameIndex,
    media: [...(input.media ?? [])].sort((left, right) => left.src.localeCompare(right.src)),
    clips: input.clips ?? null,
    effects: input.effects ?? null,
    seed: input.seed,
    width: input.width,
    height: input.height,
    pixelRatio: input.pixelRatio ?? 1,
    workingColorSpace: input.workingColorSpace ?? "srgb",
  };
}

export function computeCompositionHash(composition: object, extra: string = ""): string {
  const hash = createHash("sha256");
  hash.update(canonicalJsonString(summarizeForHash(composition)));
  hash.update(extra);
  return hash.digest("hex").slice(0, 32);
}
