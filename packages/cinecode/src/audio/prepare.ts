import { resolve } from "node:path";
import type { AudioClip, KeyframeTrack, SoundClip, TtsClip } from "../core/types/index.js";
import { synthesizeTts } from "../tts/engine.js";
import type { MediaCache } from "../media/cache.js";
import type { AudioBuffer, AudioTrackState } from "./types.js";
import { decodeAudio } from "./decode.js";
import { resampleSinc } from "./dsp-utils.js";
import { separateStems, type StemName } from "./stem-separation.js";
import type { SpatialPosition } from "./spatial.js";
import { createStreamingTrackEvaluator } from "./streaming-blocks.js";
import { recordDegradation } from "../errors/degradations.js";
import { createError, ErrorCode } from "../errors/codes.js";
import { durationToSeconds } from "../core/time-input.js";
import { frameToSeconds, timeInputToFrames, type FrameConversion } from "../core/time/index.js";

interface AuthoredAudioClip {
  readonly buffer?: AudioBuffer;
  readonly src?: string;
  readonly start?: number | string;
  readonly duration?: number | string;
  readonly trimStart?: number | string;
  readonly trimEnd?: number | string;
  readonly speed?: number;
  readonly reverse?: boolean;
  readonly loop?: boolean;
  readonly fadeIn?: number | string;
  readonly fadeOut?: number | string;
  readonly volume?: number;
  readonly pan?: number;
  readonly muted?: boolean;
  readonly name?: string;
  readonly position3d?: SpatialPosition & {
    readonly velocity?: { readonly x?: number; readonly y?: number; readonly z?: number };
  };
  readonly sidechainFrom?: string;
  readonly busId?: string;
  readonly timeRemap?: KeyframeTrack<number>;
  readonly stem?: StemName;
  readonly stemModel?: string;
}

export interface AudioPrepareOptions {
  readonly cache: MediaCache;
  readonly sampleRate: number;
  readonly channels: number;
  readonly duration: number;
  readonly trackMuted?: boolean;
  readonly trackSolo?: boolean;
  readonly trackVolume?: number;
  readonly trackBusId?: string;
  readonly stemCacheDir?: string;
  readonly conversion: FrameConversion;
  readonly trackNames: readonly string[];
  readonly deterministic?: boolean;
  readonly resampleQuality?: "linear" | "sinc";
}

function toSeconds(
  value: number | string | undefined,
  fallback: number,
  conversion: FrameConversion,
): number {
  if (typeof value === "string" && value.includes(":")) {
    return frameToSeconds(timeInputToFrames(value, conversion), conversion);
  }
  return durationToSeconds(value, conversion.fpsFloat, fallback);
}

async function sourceBuffer(
  authored: AuthoredAudioClip,
  options: AudioPrepareOptions,
): Promise<AudioBuffer | null> {
  if (authored.buffer) return authored.buffer;
  let src = authored.src;
  if (typeof src !== "string" || src.trim().length === 0) return null;
  if (authored.stem) {
    try {
      const separation = await separateStems(resolve(src), {
        cacheDir: options.stemCacheDir,
        model: authored.stemModel,
        stems: [authored.stem],
      });
      const stemPath = separation.stems[authored.stem];
      if (stemPath) src = stemPath;
    } catch (error) {
      recordDegradation({
        code: "CC5001",
        what: `stem separation (${authored.stem})`,
        reason: (error as Error).message,
        input: src,
        instead: "the original mixdown is used for this clip",
      });
    }
  }
  const decoded = await decodeAudio(resolve(src), {
    cache: options.cache,
    targetSampleRate: options.sampleRate,
    targetChannels: options.channels,
  });
  return decoded.buffer;
}

function hasSignal(buffer: AudioBuffer): boolean {
  for (let i = 0; i < buffer.data.length; i += 1) {
    if (Math.abs(buffer.data[i]!) > 1e-6) return true;
  }
  return false;
}

/** Fails when a clip ducks against a track that is missing or carries no signal. */
export function assertSidechainSources(tracks: readonly AudioTrackState[]): void {
  for (const track of tracks) {
    const source = track.sidechainFrom;
    if (!source) continue;
    const clipId = track.name ?? track.id;
    const controller = tracks.find((candidate) => (candidate.name ?? candidate.id) === source);
    if (!controller) {
      throw createError(ErrorCode.CC5001, {
        name: clipId,
        reason: `sidechain source track "${source}" does not exist`,
      });
    }
    const silent = controller.muted || (controller.blockSource ? !controller.blockSource.hasSignal() : !hasSignal(controller.buffer));
    if (silent) {
      throw createError(ErrorCode.CC5001, {
        name: clipId,
        reason: `sidechain source track "${source}" is silent`,
      });
    }
  }
}

/** Linear sample-rate conform for decoded sources when sample rate differs from target. */
function conformSampleRate(source: AudioBuffer, targetRate: number): AudioBuffer {
  const speed = source.sampleRate / targetRate;
  if (speed === 1) return source;
  const length = Math.max(1, Math.floor(source.length / speed));
  const data = new Float32Array(length * source.channels);
  for (let i = 0; i < length; i += 1) {
    const position = i * speed;
    const index = Math.floor(position);
    const next = Math.min(index + 1, source.length - 1);
    const weight = position - index;
    for (let c = 0; c < source.channels; c += 1) {
      const a = source.data[index * source.channels + c] ?? 0;
      const b = source.data[next * source.channels + c] ?? 0;
      data[i * source.channels + c] = a + (b - a) * weight;
    }
  }
  return { sampleRate: targetRate, channels: source.channels, length, data };
}

/**
 * Turns authored audio clips into streaming-capable mixer tracks without allocating
 * full-duration intermediate PCM arrays. `.buffer` materializes lazily if read directly.
 */
export async function prepareTracks(
  clips: readonly (AudioClip | SoundClip | TtsClip)[],
  options: AudioPrepareOptions,
): Promise<AudioTrackState[]> {
  const { sampleRate, duration } = options;
  const tracks: AudioTrackState[] = [];

  for (let clipIndex = 0; clipIndex < clips.length; clipIndex += 1) {
    const clip = clips[clipIndex]!;
    const synthesized = clip.type === "tts";
    const authored: AuthoredAudioClip = synthesized
      ? {
          ...(clip as TtsClip),
          buffer: await synthesizeTts(clip as TtsClip, {
            cacheDir: options.stemCacheDir,
            deterministic: options.deterministic,
          }),
        }
      : (clip as AuthoredAudioClip);
    const clipId = authored.name ?? authored.src ?? `audio clip ${clipIndex}`;
    const speed = synthesized ? 1 : (authored.speed ?? 1);
    if (!Number.isFinite(speed) || speed <= 0) {
      throw createError(ErrorCode.CC5001, {
        name: clipId,
        reason: `speed must be a positive number, got ${speed}`,
      });
    }
    if (authored.sidechainFrom !== undefined && !options.trackNames.includes(authored.sidechainFrom)) {
      throw createError(ErrorCode.CC5001, {
        name: clipId,
        reason: `sidechain source track "${authored.sidechainFrom}" does not exist`,
      });
    }
    const decoded = await sourceBuffer(authored, options);
    if (!decoded) continue;
    const source = decoded.sampleRate === sampleRate
      ? decoded
      : options.resampleQuality === "sinc"
        ? resampleSinc(decoded, sampleRate)
        : conformSampleRate(decoded, sampleRate);

    const start = Math.max(0, toSeconds(authored.start, 0, options.conversion));
    const startSample = Math.round(start * sampleRate);
    const remaining = Math.max(0, Math.round(duration * sampleRate) - startSample);
    const declared =
      authored.duration === undefined
        ? remaining
        : Math.round(toSeconds(authored.duration, 0, options.conversion) * sampleRate);
    const requested = Math.min(remaining, declared);
    if (requested <= 0) continue;

    const sourceEnd = source.length / sampleRate;
    const trimStart = Math.max(0, toSeconds(authored.trimStart, 0, options.conversion));
    const trimEnd = toSeconds(authored.trimEnd, Number.NaN, options.conversion);
    if (Number.isFinite(trimEnd) && trimEnd > sourceEnd + 1e-9) {
      throw createError(ErrorCode.CC5001, {
        name: clipId,
        reason: `trimEnd ${trimEnd}s exceeds source duration ${sourceEnd}s`,
      });
    }
    const fromFrame = Math.round(trimStart * sampleRate);
    if (fromFrame >= source.length) {
      throw createError(ErrorCode.CC5001, {
        name: clipId,
        reason: `trimStart ${trimStart}s is past source duration ${sourceEnd}s`,
      });
    }
    const toFrame = Number.isFinite(trimEnd)
      ? Math.min(Math.round(trimEnd * sampleRate), source.length)
      : source.length;
    if (toFrame <= fromFrame) {
      throw createError(ErrorCode.CC5001, {
        name: clipId,
        reason: `trimEnd ${trimEnd}s must be after trimStart ${trimStart}s`,
      });
    }

    if ((authored.pan ?? 0) !== 0 && options.channels < 2) {
      recordDegradation({
        code: "CC5001",
        what: "audio pan on mono output",
        reason: `clip "${clipId}" declares pan ${authored.pan}`,
        input: clipId,
        instead: "the clip is mixed without pan",
      });
    }
    if (authored.position3d && options.channels < 2) {
      recordDegradation({
        code: "CC5001",
        what: "3D audio position on mono output",
        reason: `clip "${clipId}" declares position3d`,
        input: clipId,
        instead: "only the distance attenuation of the position is mixed",
      });
    }

    const streaming = createStreamingTrackEvaluator({
      source,
      sampleRate,
      outputChannels: options.channels,
      fromFrame,
      toFrame,
      speed,
      reverse: authored.reverse === true,
      loop: authored.loop === true,
      requested,
      fadeInFrames: Math.round(Math.max(0, toSeconds(authored.fadeIn, 0, options.conversion)) * sampleRate),
      fadeOutFrames: Math.round(Math.max(0, toSeconds(authored.fadeOut, 0, options.conversion)) * sampleRate),
      position3d: authored.position3d,
      timeRemap: authored.timeRemap,
      videoFps: options.conversion.fpsFloat,
    });

    const busId = authored.busId ?? options.trackBusId;
    const trackVol = options.trackVolume ?? 1;
    tracks.push({
      id: authored.name ? `${authored.name}-${clipIndex}` : `audio-${clipIndex}`,
      name: authored.name,
      ...(busId ? { busId } : {}),
      sidechainFrom: authored.sidechainFrom,
      blockSource: streaming,
      get buffer(): AudioBuffer {
        return streaming.materializeBuffer();
      },
      startSample,
      endSample: startSample + streaming.length,
      volume: (authored.volume ?? 1) * trackVol,
      pan: authored.position3d ? 0 : (authored.pan ?? 0),
      muted: (options.trackMuted ?? false) || (authored.muted ?? false),
      ...(options.trackSolo ? { solo: true } : {}),
    });
  }

  return tracks;
}
