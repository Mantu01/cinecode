import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { recordProcessSpawn } from "../media/cache-helpers.js";
import { writeFileAtomicSync } from "../shared/atomic-fs.js";

export interface FfmpegBuildInfo {
  readonly version: string;
  readonly target: string;
  readonly license: string;
  readonly configureLine: string;
  readonly dependencies: Readonly<Record<string, string>>;
  readonly sourceUrls: Readonly<Record<string, string>>;
  readonly sha256: {
    readonly ffmpeg?: string;
    readonly ffprobe?: string;
  };
}

export interface KeyEncodersSummary {
  readonly h264: boolean;
  readonly hevc: boolean;
  readonly av1: boolean;
  readonly svtAv1: boolean;
  readonly vp9: boolean;
  readonly prores: boolean;
  readonly ffv1: boolean;
}

export interface FfmpegCapabilities {
  readonly version: string;
  readonly majorVersion: number | null;
  readonly sha256: string;
  readonly encoders: readonly string[];
  readonly filters: readonly string[];
  readonly hardwareEncoders: readonly string[];
  readonly keyEncoders: KeyEncodersSummary;
  readonly hasLibvmaf: boolean;
  readonly hasLibass: boolean;
  readonly hasZimg: boolean;
  readonly buildInfo?: FfmpegBuildInfo;
}

export const MINIMUM_FFMPEG_MAJOR_VERSION = 6;
export const REQUIRED_SYSTEM_ENCODERS: readonly string[] = ["libx264"];

const HARDWARE_ENCODER_SUFFIXES = ["_nvenc", "_amf", "_qsv", "_videotoolbox", "_vaapi"];

const capabilityCache = new Map<string, FfmpegCapabilities>();
const encoderListCache = new Map<string, Set<string>>();
const integrityCache = new Map<string, { readonly mtimeMs: number; readonly size: number; readonly sha256: string }>();

export function resetCapabilityCache(): void {
  capabilityCache.clear();
  encoderListCache.clear();
  integrityCache.clear();
}

export function parseFfmpegVersion(output: string): { readonly version: string; readonly majorVersion: number | null } {
  const match = output.match(/ffmpeg version ([^\s]+)/i);
  const raw = match?.[1] ?? "unknown";
  const semver = raw.replace(/^n/i, "").match(/^(\d+)(?:\.\d+)?/);
  const majorVersion = semver ? Number.parseInt(semver[1]!, 10) : null;
  return { version: raw, majorVersion: Number.isFinite(majorVersion) ? majorVersion : null };
}

export function parseFfmpegEncoders(output: string): string[] {
  const encoders: string[] = [];
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s*[VAS.][FSXBD.]{5}\s+(\S+)/.exec(line);
    if (match?.[1]) encoders.push(match[1]);
  }
  return encoders;
}

export function parseFfmpegFilters(output: string): string[] {
  const filters: string[] = [];
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s*[TSC.]{3}\s+(\S+)/.exec(line);
    if (match?.[1]) filters.push(match[1]);
  }
  return filters;
}

export function extractHardwareEncoders(encoders: readonly string[]): string[] {
  return encoders.filter((name) => HARDWARE_ENCODER_SUFFIXES.some((suffix) => name.endsWith(suffix)));
}

export function summarizeKeyEncoders(encoders: readonly string[]): KeyEncodersSummary {
  const set = new Set(encoders);
  return {
    h264: set.has("libx264") || set.has("libx264rgb") || set.has("h264_nvenc") || set.has("h264_amf") || set.has("h264_qsv") || set.has("h264_videotoolbox"),
    hevc: set.has("libx265") || set.has("hevc_nvenc") || set.has("hevc_amf") || set.has("hevc_qsv") || set.has("hevc_videotoolbox"),
    av1: set.has("libsvtav1") || set.has("libaom-av1") || set.has("librav1e") || set.has("av1_nvenc") || set.has("av1_amf") || set.has("av1_qsv"),
    svtAv1: set.has("libsvtav1"),
    vp9: set.has("libvpx-vp9") || set.has("vp9_vaapi") || set.has("vp9_qsv"),
    prores: set.has("prores_ks") || set.has("prores") || set.has("prores_videotoolbox") || set.has("prores_aw"),
    ffv1: set.has("ffv1"),
  };
}

const SHA_CHUNK_BYTES = 65536;

export function computeFileSha256(filePath: string): string {
  const resolved = resolve(filePath);
  const hash = createHash("sha256");
  const buffer = Buffer.allocUnsafe(SHA_CHUNK_BYTES);
  const fd = openSync(resolved, "r");
  try {
    let bytesRead = 0;
    while ((bytesRead = readSync(fd, buffer, 0, SHA_CHUNK_BYTES, null)) > 0) {
      hash.update(buffer.subarray(0, bytesRead));
    }
  } finally {
    closeSync(fd);
  }
  return hash.digest("hex");
}

function isHexSha256(value: string | undefined): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/i.test(value);
}

export function verifyBinaryIntegrity(
  binaryPath: string,
  expectedSha256: string | undefined,
  cacheDir?: string,
): { readonly ok: boolean; readonly actualSha256: string; readonly cached: boolean } {
  const resolved = resolve(binaryPath);
  const stat = statSync(resolved);
  const memCached = integrityCache.get(resolved);
  if (memCached && memCached.mtimeMs === stat.mtimeMs && memCached.size === stat.size) {
    const ok = !isHexSha256(expectedSha256) || memCached.sha256 === expectedSha256.toLowerCase();
    return { ok, actualSha256: memCached.sha256, cached: true };
  }

  const diskCachePath = cacheDir ? join(cacheDir, "ffmpeg-integrity.json") : null;
  if (diskCachePath && existsSync(diskCachePath)) {
    try {
      const disk = JSON.parse(readFileSync(diskCachePath, "utf8")) as Record<string, { mtimeMs: number; size: number; sha256: string }>;
      const entry = disk[resolved];
      if (entry && entry.mtimeMs === stat.mtimeMs && entry.size === stat.size && isHexSha256(entry.sha256)) {
        integrityCache.set(resolved, entry);
        const ok = !isHexSha256(expectedSha256) || entry.sha256 === expectedSha256.toLowerCase();
        return { ok, actualSha256: entry.sha256, cached: true };
      }
    } catch { // Note: handled: corrupt integrity cache is recomputed
    }
  }

  const actualSha256 = computeFileSha256(resolved);
  const record = { mtimeMs: stat.mtimeMs, size: stat.size, sha256: actualSha256 };
  integrityCache.set(resolved, record);

  if (diskCachePath) {
    try {
      const existing = existsSync(diskCachePath)
        ? (JSON.parse(readFileSync(diskCachePath, "utf8")) as Record<string, unknown>)
        : {};
      existing[resolved] = record;
      writeFileAtomicSync(diskCachePath, JSON.stringify(existing, null, 2));
    } catch { // Note: handled: cache write failure does not block execution
    }
  }

  const ok = !isHexSha256(expectedSha256) || actualSha256 === expectedSha256.toLowerCase();
  return { ok, actualSha256, cached: false };
}

function runFfmpegProbe(ffmpegPath: string, args: readonly string[]): string {
  recordProcessSpawn();
  const res = spawnSync(ffmpegPath, [...args], {
    encoding: "utf8",
    windowsHide: true,
    timeout: 5000,
  });
  return `${res.stdout ?? ""}\n${res.stderr ?? ""}`;
}

export function buildCapabilitiesFromOutputs(
  versionOutput: string,
  encodersOutput: string,
  filtersOutput: string,
  sha256: string,
  buildInfo?: FfmpegBuildInfo,
): FfmpegCapabilities {
  const { version, majorVersion } = parseFfmpegVersion(versionOutput);
  const encoders = parseFfmpegEncoders(encodersOutput);
  const filters = parseFfmpegFilters(filtersOutput);
  const filterSet = new Set(filters);
  return {
    version,
    majorVersion,
    sha256,
    encoders,
    filters,
    hardwareEncoders: extractHardwareEncoders(encoders),
    keyEncoders: summarizeKeyEncoders(encoders),
    hasLibvmaf: filterSet.has("libvmaf"),
    hasLibass: filterSet.has("ass") || filterSet.has("subtitles"),
    hasZimg: filterSet.has("zscale"),
    ...(buildInfo ? { buildInfo } : {}),
  };
}

export function probeFfmpegCapabilities(
  ffmpegPath: string,
  options: { readonly cacheDir?: string; readonly buildInfo?: FfmpegBuildInfo } = {},
): FfmpegCapabilities {
  const resolved = resolve(ffmpegPath);
  const sha256 = isHexSha256(options.buildInfo?.sha256?.ffmpeg)
    ? options.buildInfo!.sha256.ffmpeg.toLowerCase()
    : verifyBinaryIntegrity(resolved, undefined, options.cacheDir).actualSha256;

  const memCached = capabilityCache.get(sha256);
  if (memCached) return memCached;

  const diskCachePath = options.cacheDir ? join(options.cacheDir, `ffmpeg-capabilities-${sha256.slice(0, 16)}.json`) : null;
  if (diskCachePath && existsSync(diskCachePath)) {
    try {
      const parsed = JSON.parse(readFileSync(diskCachePath, "utf8")) as FfmpegCapabilities;
      if (parsed.sha256 === sha256) {
        capabilityCache.set(sha256, parsed);
        return parsed;
      }
    } catch { // Note: handled: corrupt capability cache is reprobed
    }
  }

  const versionOut = runFfmpegProbe(resolved, ["-hide_banner", "-version"]);
  const encodersOut = runFfmpegProbe(resolved, ["-hide_banner", "-encoders"]);
  const filtersOut = runFfmpegProbe(resolved, ["-hide_banner", "-filters"]);
  const caps = buildCapabilitiesFromOutputs(versionOut, encodersOut, filtersOut, sha256, options.buildInfo);

  capabilityCache.set(sha256, caps);
  if (diskCachePath) {
    try {
      writeFileAtomicSync(diskCachePath, JSON.stringify(caps, null, 2));
    } catch { // Note: handled: cache write failure does not block execution
    }
  }
  return caps;
}

export function meetsMinimumFfmpegRequirements(
  caps: FfmpegCapabilities,
  minMajor = MINIMUM_FFMPEG_MAJOR_VERSION,
  requiredEncoders: readonly string[] = REQUIRED_SYSTEM_ENCODERS,
): { readonly ok: boolean; readonly reason?: string } {
  if (caps.majorVersion !== null && caps.majorVersion < minMajor) {
    return { ok: false, reason: `FFmpeg major version ${caps.majorVersion} is below minimum ${minMajor}` };
  }
  const encoderSet = new Set(caps.encoders);
  const missing = requiredEncoders.filter((enc) => !encoderSet.has(enc));
  if (missing.length > 0) {
    return { ok: false, reason: `FFmpeg binary is missing required encoder(s): ${missing.join(", ")}` };
  }
  return { ok: true };
}

const CODEC_ENCODER_CANDIDATES: Readonly<Record<string, readonly string[]>> = {
  h264: ["libx264", "libx264rgb", "h264_nvenc", "h264_amf", "h264_qsv", "h264_videotoolbox", "nvenc", "nvenc_h264"],
  hevc: ["libx265", "hevc_nvenc", "hevc_amf", "hevc_qsv", "hevc_videotoolbox", "nvenc_hevc"],
  h265: ["libx265", "hevc_nvenc", "hevc_amf", "hevc_qsv", "hevc_videotoolbox", "nvenc_hevc"],
  av1: ["libsvtav1", "libaom-av1", "librav1e", "av1_nvenc", "av1_amf", "av1_qsv", "av1_vaapi"],
  vp9: ["libvpx-vp9", "vp9_vaapi", "vp9_qsv"],
  prores: ["prores_ks", "prores", "prores_videotoolbox", "prores_aw"],
  ffv1: ["ffv1"],
};

export function probeAvailableEncoders(ffmpegPath: string): Set<string> {
  const cached = encoderListCache.get(ffmpegPath);
  if (cached) return cached;
  try {
    const out = runFfmpegProbe(ffmpegPath, ["-hide_banner", "-encoders"]);
    const encoders = new Set(parseFfmpegEncoders(out));
    encoderListCache.set(ffmpegPath, encoders);
    return encoders;
  } catch {
    // Note: handled: callers inspect empty set or throw coded error
    return new Set<string>();
  }
}

export function hasCodecEncoder(codec: string, encoders: ReadonlySet<string>): boolean {
  const candidates = CODEC_ENCODER_CANDIDATES[codec.toLowerCase()];
  return candidates ? candidates.some((name) => encoders.has(name)) : encoders.has(codec);
}

export function probeAvifEncoder(ffmpegPath: string): string | null {
  const encoders = probeAvailableEncoders(ffmpegPath);
  return ["libaom-av1", "libsvtav1", "librav1e"].find((name) => encoders.has(name)) ?? null;
}
