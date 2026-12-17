import { createError, ErrorCode } from "../errors/index.js";
import type { AudioBus } from "../core/types/index.js";
import type {
  AudioBlockConsumer,
  AudioStreamSource,
  AudioTrackState,
  ChannelConversion,
  ExcludedTrack,
  MixReport,
  MixResult,
} from "./types.js";
import { createBusMixEngine } from "./bus-mixer.js";
import { createSilentBuffer } from "./synth/index.js";
import { CHANNEL_LAYOUTS, type ChannelLayout } from "./channels.js";
import { recordDegradation } from "../errors/degradations.js";
import { createBlockLimiter } from "./limiter.js";
import {
  trackKey,
  buildSidechainPairs,
  fillSidechainGains,
  hasFiniteSamples,
  mixTrackBlock,
} from "./mixer-block.js";

export { createBlockLimiter } from "./limiter.js";
export { trackKey, mixTrackBlock } from "./mixer-block.js";

export interface SidechainConfig {
  readonly targetTrackName: string;
  readonly sidechainTrackName: string;
  readonly threshold?: number;
  readonly ratio?: number;
  readonly attackMs?: number;
  readonly releaseMs?: number;
  readonly kneeWidth?: number;
}

export interface MixerOptions {
  readonly sampleRate: number;
  readonly channels: number;
  readonly masterVolume: number;
  readonly duration: number;
  readonly sidechains?: readonly SidechainConfig[];
  readonly buses?: readonly AudioBus[];
  readonly blockSize?: number;
}

const DEFAULT_BLOCK_FRAMES = 4096;
/** Peaks below -60 dBFS count as silence for the mux decision. */
export const AUDIBLE_PEAK_THRESHOLD = 0.001;

export function streamMixer(
  tracks: readonly AudioTrackState[],
  options: MixerOptions,
): AudioStreamSource & {
  readonly report: MixReport;
  streamBlocksSync(consumer: (block: Float32Array, frames: number) => void): { peak: number; limited: boolean };
} {
  const { sampleRate, channels, duration } = options;
  const masterVolume = Number.isFinite(options.masterVolume) ? options.masterVolume : 1;
  const blockFrames = Math.max(1, Math.floor(options.blockSize ?? DEFAULT_BLOCK_FRAMES));
  const totalFrames = Math.max(0, Math.round(duration * sampleRate));

  const mutedTracks: string[] = [];
  const excludedTracks: ExcludedTrack[] = [];
  const audible: AudioTrackState[] = [];
  for (const track of tracks) {
    if (track.muted) {
      mutedTracks.push(trackKey(track));
      continue;
    }
    if (!hasFiniteSamples(track)) {
      excludedTracks.push({ id: track.id, name: track.name, reason: "non-finite samples" });
      recordDegradation({
        code: "CC5001",
        what: "audio track excluded from the mix",
        reason: `track "${trackKey(track)}" contains non-finite samples`,
        input: trackKey(track),
        instead: "the remaining tracks are mixed",
      });
      continue;
    }
    audible.push(track);
  }

  const surroundLayout: ChannelLayout | undefined =
    channels > 2
      ? Object.values(CHANNEL_LAYOUTS).find((layout) => layout.channels === channels)
      : undefined;
  const channelConversions: ChannelConversion[] = [];
  let maxTrackChannels = channels;
  for (const track of audible) {
    const from = track.blockSource ? track.blockSource.channels : track.buffer.channels;
    if (from > maxTrackChannels) maxTrackChannels = from;
    if (from === channels) continue;
    const kind = from < channels ? "upmix" : "downmix";
    channelConversions.push({ id: track.id, name: track.name, from, to: channels, kind });
    if (kind === "downmix") {
      recordDegradation({
        code: "CC5001",
        what: "audio channel downmix",
        reason: `track "${trackKey(track)}" has ${from} channels, the output has ${channels}`,
        input: trackKey(track),
        instead: "channels are averaged into the output layout",
      });
    }
  }

  const pairs = buildSidechainPairs(audible, options.sidechains ?? [], sampleRate);
  const pairGains = pairs.map(() => new Float32Array(blockFrames));
  const pairLookup = new Map<string, number>();
  pairs.forEach((pair, index) => pairLookup.set(pair.targetId, index));

  const busEngine =
    (options.buses && options.buses.length > 0) ||
    audible.some((t) => (t.busId !== undefined && t.busId !== "master") || t.solo === true)
      ? createBusMixEngine(tracks, options.buses, sampleRate, channels, blockFrames)
      : null;

  const trackScratch = new Float32Array(blockFrames * maxTrackChannels);
  let peakEstimate = 0;
  for (const track of audible) {
    if (busEngine && !busEngine.isTrackActive(track)) continue;
    if (track.blockSource) {
      const sampleFrames = Math.min(track.blockSource.length, blockFrames);
      if (sampleFrames > 0) {
        track.blockSource.readBlock(0, sampleFrames, trackScratch);
        const span = sampleFrames * track.blockSource.channels;
        for (let i = 0; i < span; i += 10) {
          const v = Math.abs(trackScratch[i]!);
          if (v > peakEstimate) peakEstimate = v;
        }
      }
      if (peakEstimate === 0 && Math.abs(track.volume) > 0 && track.blockSource.hasSignal()) {
        peakEstimate = Math.max(peakEstimate, AUDIBLE_PEAK_THRESHOLD * 2 * Math.abs(track.volume));
      }
      continue;
    }
    const data = track.buffer.data;
    const bLen = data.length;
    const step = Math.max(1, Math.floor(bLen / 2048));
    for (let i = 0; i < bLen; i += step) {
      const v = Math.abs(data[i]!) * Math.abs(track.volume);
      if (v > peakEstimate) peakEstimate = v;
    }
  }

  const activeTrackCount = busEngine ? audible.filter((t) => busEngine.isTrackActive(t)).length : audible.length;
  const report: MixReport = {
    durationSeconds: duration,
    tracksMixed: activeTrackCount,
    mutedTracks,
    excludedTracks,
    channelConversions,
    peakBeforeLimit: peakEstimate,
    peakAfterLimit: peakEstimate > 0.95 ? 0.95 : peakEstimate,
    limiterEngaged: peakEstimate > 0.95,
    silent: activeTrackCount === 0,
    allocation: {
      blockFrames,
      scratchBytes: blockFrames * channels * 4 + pairGains.reduce((sum, curve) => sum + curve.byteLength, 0),
      outputBytes: totalFrames * channels * 4,
    },
  };

  const renderMixBlock = (
    scratch: Float32Array,
    blockStart: number,
    frames: number,
    limiter: ReturnType<typeof createBlockLimiter>,
  ): void => {
    const span = frames * channels;
    scratch.fill(0, 0, span);
    for (let index = 0; index < pairs.length; index += 1) {
      fillSidechainGains(pairs[index]!, pairGains[index]!, blockStart, frames, trackScratch);
    }
    if (busEngine) {
      busEngine.processBlock(scratch, blockStart, frames, channels, audible, pairs, pairGains, pairLookup, surroundLayout, trackScratch);
    } else {
      for (const track of audible) {
        const curveIndex = pairLookup.get(track.id);
        mixTrackBlock(
          track,
          scratch,
          blockStart,
          frames,
          channels,
          curveIndex === undefined ? undefined : pairGains[curveIndex],
          surroundLayout,
          trackScratch,
        );
      }
    }
    for (let i = 0; i < span; i += 1) {
      const mixed = scratch[i]! * masterVolume;
      scratch[i] = Number.isFinite(mixed) ? (Math.abs(mixed) < 1e-25 ? 0 : mixed) : 0;
    }
    limiter.processBlock(scratch, 0, frames);
  };

  return {
    sampleRate,
    channels,
    duration,
    totalFrames,
    report,
    streamBlocksSync(consumer: (block: Float32Array, frames: number) => void): { peak: number; limited: boolean } {
      const scratch = new Float32Array(blockFrames * channels);
      const limiter = createBlockLimiter(sampleRate, channels, totalFrames);
      for (let blockStart = 0; blockStart < totalFrames; blockStart += blockFrames) {
        const frames = Math.min(blockFrames, totalFrames - blockStart);
        renderMixBlock(scratch, blockStart, frames, limiter);
        consumer(scratch, frames);
      }
      return { peak: limiter.peakAfter, limited: limiter.engaged };
    },
    async streamBlocks(consumer: AudioBlockConsumer, signal?: AbortSignal): Promise<{ peak: number; limited: boolean }> {
      const scratch = new Float32Array(blockFrames * channels);
      const limiter = createBlockLimiter(sampleRate, channels, totalFrames);
      for (let blockStart = 0; blockStart < totalFrames; blockStart += blockFrames) {
        if (signal?.aborted) throw createError(ErrorCode.CC4003);
        const frames = Math.min(blockFrames, totalFrames - blockStart);
        renderMixBlock(scratch, blockStart, frames, limiter);
        await consumer(scratch, frames);
      }
      return { peak: limiter.peakAfter, limited: limiter.engaged };
    },
  };
}

function runMix(tracks: readonly AudioTrackState[], options: MixerOptions): MixResult {
  const { sampleRate, channels, duration } = options;
  const streamSource = streamMixer(tracks, options);
  const totalFrames = streamSource.totalFrames;
  const isLongTimeline = duration > 30;
  const output = isLongTimeline
    ? { sampleRate, channels, length: totalFrames, data: new Float32Array(0) }
    : createSilentBuffer(sampleRate, duration, channels);

  if (isLongTimeline) {
    return {
      buffer: output,
      peakLevel: streamSource.report.peakBeforeLimit,
      limiterEngaged: streamSource.report.limiterEngaged,
      limiterDuration: 0,
      limiterPeak: streamSource.report.peakAfterLimit,
      report: streamSource.report,
      streamSource,
    };
  }

  let offset = 0;
  const result = streamSource.streamBlocksSync((block, frames) => {
    output.data.set(block.subarray(0, frames * channels), offset);
    offset += frames * channels;
  });

  return {
    buffer: output,
    peakLevel: streamSource.report.peakBeforeLimit,
    limiterEngaged: result.limited,
    limiterDuration: 0,
    limiterPeak: result.peak,
    report: {
      ...streamSource.report,
      peakAfterLimit: result.peak,
      limiterEngaged: result.limited,
      silent: tracks.length === 0 || streamSource.report.peakBeforeLimit < AUDIBLE_PEAK_THRESHOLD,
    },
    streamSource,
  };
}

export function createMixer(options: MixerOptions): {
  addTrack: (track: AudioTrackState) => void;
  mix: () => MixResult;
} {
  const tracks: AudioTrackState[] = [];
  return {
    addTrack(track: AudioTrackState): void {
      tracks.push(track);
    },
    mix(): MixResult {
      return runMix(tracks, options);
    },
  };
}

export function mixTracks(tracks: AudioTrackState[], options: MixerOptions): MixResult {
  return runMix(tracks, options);
}
