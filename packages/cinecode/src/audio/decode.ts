import { spawn } from "node:child_process";
import { resolveBinary } from "../binary/resolver.js";
import type { AudioBuffer } from "./types.js";
import type { MediaCache } from "../media/cache.js";
import { createError, ErrorCode } from "../errors/codes.js";

export interface AudioDecodeOptions {
  cache?: MediaCache;
  targetSampleRate: number;
  targetChannels: number;
}

export interface DecodedAudio {
  readonly buffer: AudioBuffer;
  readonly duration: number;
  readonly originalSampleRate: number;
  readonly originalChannels: number;
}

export async function getAudioInfo(filePath: string): Promise<{
  duration: number;
  sampleRate: number;
  channels: number;
  codec: string;
}> {
  return new Promise((resolve, reject) => {
    const args = [
      "-v",
      "error",
      "-protocol_whitelist",
      "file,pipe",
      "-select_streams",
      "a:0",
      "-show_entries",
      "stream=sample_rate,channels,duration,codec_name",
      "-of",
      "json",
      filePath,
    ];

    const child = spawn(resolveBinary("ffprobe").path, args, { windowsHide: true });
    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    child.on("close", (code) => {
      if (code !== 0) {
        reject(createError(ErrorCode.CC2003, { path: filePath, reason: `ffprobe failed: ${stderr}` }, { location: { file: filePath } }));
        return;
      }
      try {
        const data = JSON.parse(stdout);
        const stream = data.streams?.[0];
        if (!stream) {
          reject(createError(ErrorCode.CC2003, { path: filePath, reason: "No audio stream found" }, { location: { file: filePath } }));
          return;
        }
        resolve({
          duration: parseFloat(stream.duration) || 0,
          sampleRate: Number(stream.sample_rate) || 48000,
          channels: Number(stream.channels) || 2,
          codec: String(stream.codec_name) || "unknown",
        });
      } catch (error) {
        reject(createError(ErrorCode.CC2003, { path: filePath, reason: `Failed to parse ffprobe output: ${error instanceof Error ? error.message : String(error)}` }, { location: { file: filePath }, cause: error }));
      }
    });

    child.on("error", (err) => {
      reject(createError(ErrorCode.CC2003, { path: filePath, reason: `Failed to spawn ffprobe: ${err.message}` }, { location: { file: filePath }, cause: err }));
    });
  });
}

export async function decodeAudioFile(
  filePath: string,
  options: AudioDecodeOptions,
): Promise<DecodedAudio> {
  const cache = options.cache;
  const cachedAudio = cache
    ? await cache.getAudioBuffer(filePath, options.targetSampleRate, options.targetChannels)
    : null;
  if (cachedAudio) {
    const rawBuf = cachedAudio.buffer.byteOffset % 4 === 0
      ? cachedAudio.buffer
      : Buffer.from(cachedAudio.buffer);
    const float32 = new Float32Array(rawBuf.buffer, rawBuf.byteOffset, rawBuf.byteLength / 4);
    return {
      buffer: {
        sampleRate: options.targetSampleRate,
        channels: options.targetChannels,
        length: float32.length / options.targetChannels,
        data: float32,
      },
      duration: cachedAudio.duration,
      originalSampleRate: cachedAudio.originalSampleRate,
      originalChannels: cachedAudio.originalChannels,
    };
  }

  const info = await getAudioInfo(filePath);

  return new Promise((resolve, reject) => {
    const args = [
      "-v",
      "error",
      "-protocol_whitelist",
      "file,pipe",
      "-i",
      filePath,
      "-f",
      "f32le",
      "-ar",
      String(options.targetSampleRate),
      "-ac",
      String(options.targetChannels),
      "-",
    ];

    const child = spawn(resolveBinary("ffmpeg").path, args, { windowsHide: true });
    const chunks: Buffer[] = [];
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      chunks.push(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    child.on("close", async (code) => {
      if (code !== 0) {
        reject(new Error(`ffmpeg audio decode failed: ${stderr}`));
        return;
      }

      const buffer = Buffer.concat(chunks);
      const float32 = new Float32Array(buffer.buffer, buffer.byteOffset, buffer.byteLength / 4);

      const decoded: DecodedAudio = {
        buffer: {
          sampleRate: options.targetSampleRate,
          channels: options.targetChannels,
          length: float32.length / options.targetChannels,
          data: float32,
        },
        duration: info.duration,
        originalSampleRate: info.sampleRate,
        originalChannels: info.channels,
      };

      const rawAudioBytes = Buffer.from(float32.buffer, float32.byteOffset, float32.byteLength);
      await cache
        ?.setAudioBuffer(filePath, options.targetSampleRate, options.targetChannels, {
          buffer: rawAudioBytes,
          duration: decoded.duration,
          originalSampleRate: info.sampleRate,
          originalChannels: info.channels,
        })
        .catch(() => {});

      resolve(decoded);
    });

    child.on("error", (err) => {
      reject(new Error(`Failed to spawn ffmpeg: ${err.message}`));
    });
  });
}

export async function decodeVideoAudioTrack(
  filePath: string,
  options: AudioDecodeOptions,
): Promise<DecodedAudio | null> {
  const info = await getAudioInfo(filePath);
  if (!info || info.duration === 0) return null;
  return decodeAudioFile(filePath, options);
}

export function createAudioBufferFromData(
  data: Float32Array,
  sampleRate: number,
  channels: number,
): AudioBuffer {
  return {
    sampleRate,
    channels,
    length: data.length / channels,
    data,
  };
}
