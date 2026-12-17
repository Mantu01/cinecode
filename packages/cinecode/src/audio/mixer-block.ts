import type { AudioTrackState } from "./types.js";
import { surroundGainsForAzimuth, type ChannelLayout } from "./channels.js";
import { computeSidechainGain, type SidechainCompressParams } from "./sidechain.js";
import type { SidechainConfig } from "./mixer.js";

export interface SidechainPair {
  readonly targetId: string;
  readonly controller: AudioTrackState;
  readonly params: SidechainCompressParams;
  readonly attack: number;
  readonly release: number;
  envelope: number;
}

export function trackKey(track: AudioTrackState): string {
  return track.name ?? track.id;
}

export function followerCoefficient(ms: number, sampleRate: number): number {
  if (ms <= 0) return 0;
  return Math.exp(-1 / ((ms / 1000) * sampleRate));
}

export function buildSidechainPairs(
  tracks: readonly AudioTrackState[],
  configured: readonly SidechainConfig[],
  sampleRate: number,
): SidechainPair[] {
  const requested: SidechainConfig[] = [...configured];
  for (const track of tracks) {
    if (track.sidechainFrom) {
      requested.push({
        targetTrackName: trackKey(track),
        sidechainTrackName: track.sidechainFrom,
      });
    }
  }
  const byTarget = new Map<string, SidechainPair>();
  for (const pair of requested) {
    const target = tracks.find((track) => trackKey(track) === pair.targetTrackName);
    const controller = tracks.find((track) => trackKey(track) === pair.sidechainTrackName);
    if (!target || !controller || target === controller) continue;
    byTarget.set(target.id, {
      targetId: target.id,
      controller,
      params: {
        threshold: pair.threshold ?? -20,
        ratio: pair.ratio ?? 4,
        kneeWidth: pair.kneeWidth ?? 0,
      },
      attack: followerCoefficient(pair.attackMs ?? 10, sampleRate),
      release: followerCoefficient(pair.releaseMs ?? 100, sampleRate),
      envelope: 0,
    });
  }
  return [...byTarget.values()];
}

export function fillSidechainGains(
  pair: SidechainPair,
  gains: Float32Array,
  blockStart: number,
  frames: number,
  scratch?: Float32Array,
): void {
  const { controller } = pair;
  const ctrlSource = controller.blockSource;
  if (ctrlSource) {
    const ch = ctrlSource.channels;
    const overlapStart = Math.max(0, blockStart - controller.startSample);
    const overlapEnd = Math.min(ctrlSource.length, blockStart + frames - controller.startSample);
    const overlapFrames = Math.max(0, overlapEnd - overlapStart);
    const buf = scratch && scratch.length >= overlapFrames * ch ? scratch : new Float32Array(Math.max(1, overlapFrames * ch));
    if (overlapFrames > 0) {
      ctrlSource.readBlock(overlapStart, overlapFrames, buf);
    }
    for (let frame = 0; frame < frames; frame += 1) {
      const sourceFrame = blockStart + frame - controller.startSample;
      let level = 0;
      if (sourceFrame >= overlapStart && sourceFrame < overlapEnd) {
        const relFrame = sourceFrame - overlapStart;
        const base = relFrame * ch;
        for (let channel = 0; channel < ch; channel += 1) {
          const value = Math.abs(buf[base + channel]!);
          if (value > level) level = value;
        }
      }
      const coeff = level > pair.envelope ? pair.attack : pair.release;
      pair.envelope = coeff * pair.envelope + (1 - coeff) * level;
      gains[frame] = computeSidechainGain(pair.envelope, pair.params);
    }
    return;
  }

  for (let frame = 0; frame < frames; frame += 1) {
    const sourceFrame = blockStart + frame - controller.startSample;
    let level = 0;
    if (sourceFrame >= 0 && sourceFrame < controller.buffer.length) {
      const base = sourceFrame * controller.buffer.channels;
      for (let channel = 0; channel < controller.buffer.channels; channel += 1) {
        const value = Math.abs(controller.buffer.data[base + channel]!);
        if (value > level) level = value;
      }
    }
    const coeff = level > pair.envelope ? pair.attack : pair.release;
    pair.envelope = coeff * pair.envelope + (1 - coeff) * level;
    gains[frame] = computeSidechainGain(pair.envelope, pair.params);
  }
}

export function hasFiniteSamples(track: AudioTrackState): boolean {
  if (track.blockSource) return track.blockSource.hasFiniteSamples();
  const { data } = track.buffer;
  for (let i = 0; i < data.length; i += 1) {
    if (!Number.isFinite(data[i])) return false;
  }
  return true;
}

export function mixTrackBlock(
  track: AudioTrackState,
  block: Float32Array,
  blockStart: number,
  frames: number,
  channels: number,
  duckCurve: Float32Array | undefined,
  surroundLayout: ChannelLayout | undefined,
  trackScratch?: Float32Array,
): void {
  const blockSource = track.blockSource;
  const trackChannels = blockSource ? blockSource.channels : track.buffer.channels;
  const trackLength = blockSource ? blockSource.length : track.buffer.length;
  let data: Float32Array;
  let dataOffsetFrames = 0;
  if (blockSource) {
    const overlapStart = Math.max(0, blockStart - track.startSample);
    const overlapEnd = Math.min(trackLength, blockStart + frames - track.startSample);
    const overlapFrames = Math.max(0, overlapEnd - overlapStart);
    if (overlapFrames === 0) return;
    data = trackScratch && trackScratch.length >= overlapFrames * trackChannels
      ? trackScratch
      : new Float32Array(overlapFrames * trackChannels);
    blockSource.readBlock(overlapStart, overlapFrames, data);
    dataOffsetFrames = overlapStart;
  } else {
    data = track.buffer.data;
  }
  const volume = track.volume;
  const pan = Math.max(-1, Math.min(1, track.pan));
  const panAngle = ((pan + 1) * Math.PI) / 4;
  const monoPanL = Math.cos(panAngle);
  const monoPanR = Math.sin(panAngle);
  const stereoBalL = pan > 0 ? Math.cos((pan * Math.PI) / 2) : 1;
  const stereoBalR = pan < 0 ? Math.cos((-pan * Math.PI) / 2) : 1;
  const surroundGains =
    track.surroundPosition && surroundLayout
      ? surroundGainsForAzimuth(
          surroundLayout,
          track.surroundPosition.azimuthDegrees,
          track.surroundPosition.lfeSend ?? 0,
        )
      : undefined;

  for (let frame = 0; frame < frames; frame += 1) {
    const timelineFrame = blockStart + frame;
    if (timelineFrame < track.startSample || timelineFrame >= track.endSample) continue;
    const sourceFrame = timelineFrame - track.startSample;
    if (sourceFrame < 0 || sourceFrame >= trackLength) continue;
    const sourceIndex = (sourceFrame - dataOffsetFrames) * trackChannels;
    const outIndex = frame * channels;
    const duck = duckCurve ? (duckCurve[frame] ?? 1) : 1;
    const gain = volume * duck;
    if (channels === 1) {
      let sum = 0;
      for (let channel = 0; channel < trackChannels; channel += 1) sum += data[sourceIndex + channel]!;
      block[outIndex]! += (sum / trackChannels) * gain;
      continue;
    }
    if (channels === 2) {
      if (trackChannels === 1) {
        const value = data[sourceIndex]! * gain;
        block[outIndex]! += value * monoPanL;
        block[outIndex + 1]! += value * monoPanR;
      } else {
        block[outIndex]! += data[sourceIndex]! * gain * stereoBalL;
        block[outIndex + 1]! += data[sourceIndex + 1]! * gain * stereoBalR;
      }
      continue;
    }
    for (let channel = 0; channel < trackChannels; channel += 1) {
      const value = data[sourceIndex + channel]! * gain;
      if (surroundGains) {
        if (trackChannels === 1) {
          for (let target = 0; target < channels; target += 1) {
            block[outIndex + target]! += value * (surroundGains[target] ?? 0);
          }
        } else {
          block[outIndex + Math.min(channels - 1, channel)]! += value;
        }
      } else if (trackChannels === 1) {
        block[outIndex]! += value * 0.707;
        block[outIndex + 1]! += value * 0.707;
      } else {
        block[outIndex + Math.min(channels - 1, channel)]! += value;
      }
    }
  }
}
