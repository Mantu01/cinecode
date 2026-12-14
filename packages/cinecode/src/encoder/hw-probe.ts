import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { release } from "node:os";
import { join } from "node:path";
import { probeFfmpegCapabilities, type FfmpegCapabilities } from "../binary/capabilities.js";
import { resolveBinary } from "../binary/resolver.js";
import { writeFileAtomicSync } from "../shared/atomic-fs.js";
import {
  HARDWARE_ENCODER_SPECS,
  VENDOR_PRIORITY,
  VENDOR_VALIDATION_STATUS,
  isEncoderProbedAvailable,
  isHardwareEncoderName,
  pickHardwareBackend,
  vendorForEncoderName,
  type EncoderBackend,
  type HardwareVendor,
  type HwEncoderSpec,
  type HwProbeEntry,
  type HwProfile,
  type ProbeVideoCodec,
} from "../core/hardware-specs.js";
import { registerHardwareProber } from "../core/quality.js";
import { recordProcessSpawn } from "../media/instrumentation.js";
import { resolveVaapiDevice } from "./vaapi-device.js";

export {
  HARDWARE_ENCODER_SPECS,
  VENDOR_PRIORITY,
  VENDOR_VALIDATION_STATUS,
  isEncoderProbedAvailable,
  isHardwareEncoderName,
  pickHardwareBackend,
  vendorForEncoderName,
  type EncoderBackend,
  type HardwareVendor,
  type HwEncoderSpec,
  type HwProbeEntry,
  type HwProfile,
  type ProbeVideoCodec,
};

export interface TrialEncodeResult {
  readonly ok: boolean;
  readonly durationMs: number;
  readonly reason?: string;
}

export interface ProbeHardwareOptions {
  readonly ffmpegPath?: string;
  readonly cacheDir?: string;
  readonly capabilities?: FfmpegCapabilities;
  readonly driverIdentity?: string;
  readonly timeoutMs?: number;
  readonly force?: boolean;
  readonly runTrial?: (ffmpegPath: string, spec: HwEncoderSpec, timeoutMs: number) => TrialEncodeResult;
}

const memoryCache = new Map<string, HwProfile>();
let cachedHwDriverIdentity: string | null = null;

export function resetHwProfileCache(): void {
  memoryCache.clear();
  cachedHwDriverIdentity = null;
}

export function detectDriverIdentity(): string {
  if (cachedHwDriverIdentity !== null) return cachedHwDriverIdentity;
  if (process.platform === "win32" || process.platform === "linux") {
    try {
      const out = execFileSync("nvidia-smi", ["--query-gpu=name,driver_version", "--format=csv,noheader"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        windowsHide: true,
        timeout: 1500,
      }).trim();
      if (out.length > 0) {
        cachedHwDriverIdentity = `nvidia:${out.replace(/\r?\n/g, ";")}`;
        return cachedHwDriverIdentity;
      }
    } catch { // Note: handled: nvidia-smi absent on non-NVIDIA hosts
    }
  }
  cachedHwDriverIdentity = `${process.platform}-${process.arch}-${release()}`;
  return cachedHwDriverIdentity;
}

export function buildTrialEncodeArgs(spec: HwEncoderSpec): string[] {
  const base = [
    "-v", "error", "-y",
    "-f", "lavfi",
    "-i", "color=c=black:s=256x256:d=0.04:r=25",
    "-frames:v", "1",
  ];
  if (spec.vendor === "vaapi") {
    return [...base, "-vaapi_device", resolveVaapiDevice(), "-vf", "format=nv12,hwupload", "-c:v", spec.encoder, "-f", "null", "-"];
  }
  return [...base, "-pix_fmt", "yuv420p", "-c:v", spec.encoder, "-f", "null", "-"];
}

function defaultRunTrial(ffmpegPath: string, spec: HwEncoderSpec, timeoutMs: number): TrialEncodeResult {
  const started = Date.now();
  try {
    recordProcessSpawn();
    const res = spawnSync(ffmpegPath, buildTrialEncodeArgs(spec), {
      encoding: "utf8",
      windowsHide: true,
      timeout: timeoutMs,
    });
    const durationMs = Date.now() - started;
    if (res.error || res.status !== 0) {
      const detail = res.error?.message ?? (res.stderr ?? "").trim();
      return { ok: false, durationMs, reason: detail || `exit ${res.status ?? "unknown"}` };
    }
    return { ok: true, durationMs };
  } catch (err) {
    return {
      ok: false,
      durationMs: Date.now() - started,
      reason: err instanceof Error ? err.message : String(err),
    };
  }
}

export function probeHardwareEncoders(options: ProbeHardwareOptions = {}): HwProfile {
  const ffmpegPath = options.ffmpegPath ?? resolveBinary("ffmpeg").path;
  const caps = options.capabilities ?? probeFfmpegCapabilities(ffmpegPath, { cacheDir: options.cacheDir });
  const osKey = `${process.platform}-${process.arch}`;
  const driverIdentity = options.driverIdentity ?? detectDriverIdentity();
  const cacheKey = `${caps.sha256}:${osKey}:${driverIdentity}`;

  if (!options.force) {
    const mem = memoryCache.get(cacheKey);
    if (mem) return mem;

    if (options.cacheDir) {
      const diskPath = join(options.cacheDir, "hw-profile.json");
      if (existsSync(diskPath)) {
        try {
          const parsed = JSON.parse(readFileSync(diskPath, "utf8")) as HwProfile;
          if (
            parsed.ffmpegSha256 === caps.sha256
            && parsed.os === osKey
            && parsed.driverIdentity === driverIdentity
            && Array.isArray(parsed.entries)
          ) {
            memoryCache.set(cacheKey, parsed);
            return parsed;
          }
        } catch { // Note: handled: corrupt hw-profile cache is reprobed
        }
      }
    }
  }

  const availableInBinary = new Set(caps.hardwareEncoders);
  const timeoutMs = options.timeoutMs ?? 1500;
  const runTrial = options.runTrial ?? defaultRunTrial;
  const entries: HwProbeEntry[] = [];

  for (const spec of HARDWARE_ENCODER_SPECS) {
    if (!availableInBinary.has(spec.encoder)) {
      entries.push({
        encoder: spec.encoder,
        vendor: spec.vendor,
        codec: spec.codec,
        available: false,
        reason: "not present in ffmpeg binary",
      });
      continue;
    }
    const trial = runTrial(ffmpegPath, spec, timeoutMs);
    entries.push({
      encoder: spec.encoder,
      vendor: spec.vendor,
      codec: spec.codec,
      available: trial.ok,
      durationMs: trial.durationMs,
      ...(trial.ok ? {} : { reason: trial.reason ?? "trial encode failed" }),
    });
  }

  const profile: HwProfile = {
    ffmpegSha256: caps.sha256,
    os: osKey,
    driverIdentity,
    probedAt: new Date().toISOString(),
    entries,
  };

  memoryCache.set(cacheKey, profile);
  if (options.cacheDir) {
    try {
      writeFileAtomicSync(join(options.cacheDir, "hw-profile.json"), JSON.stringify(profile, null, 2));
    } catch { // Note: handled: cache write failure does not block execution
    }
  }
  return profile;
}

registerHardwareProber(probeHardwareEncoders, resetHwProfileCache);
