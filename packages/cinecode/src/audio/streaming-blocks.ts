import type { KeyframeTrack } from "../core/types/index.js";
import { resolveAnimatedProp } from "../core/keyframes/engine.js";
import { createConversion } from "../core/time/convert.js";
import { spatialAttenuation, onePoleCoefficient, type SpatialPosition } from "./spatial/attenuation.js";
import { computeStereoSpan } from "./spatial/panning.js";
import type { AudioBuffer, AudioTrackBlockSource } from "./types.js";

const LOOP_SEAM_SECONDS = 0.01;

export interface StreamingTrackSpec {
  readonly source: AudioBuffer;
  readonly sampleRate: number;
  readonly outputChannels: number;
  readonly fromFrame: number;
  readonly toFrame: number;
  readonly speed: number;
  readonly reverse: boolean;
  readonly loop: boolean;
  readonly requested: number;
  readonly fadeInFrames: number;
  readonly fadeOutFrames: number;
  readonly position3d?: SpatialPosition;
  readonly timeRemap?: KeyframeTrack<number>;
  readonly videoFps?: number;
}

export interface PreparedStreamingTrack extends AudioTrackBlockSource {
  materializeBuffer(): AudioBuffer;
}

/** Evaluates clip trim/speed/reverse/loop/fade/spatial deterministically in caller blocks. */
export function createStreamingTrackEvaluator(spec: StreamingTrackSpec): PreparedStreamingTrack {
  const {
    source,
    sampleRate,
    outputChannels,
    fromFrame,
    toFrame,
    speed,
    reverse,
    loop,
    requested,
    fadeInFrames,
    fadeOutFrames,
    position3d,
    timeRemap,
    videoFps,
  } = spec;

  const sc = source.channels;
  const hasTimeRemap = timeRemap !== undefined && timeRemap.length > 0;
  const remapFps = videoFps && videoFps > 0 ? videoFps : 30;
  const remapConversion = hasTimeRemap ? createConversion(remapFps) : null;
  const trimmedCount = Math.max(1, toFrame - fromFrame);
  const resampledLen =
    speed === 1
      ? trimmedCount
      : Math.max(1, Math.min(Math.floor(trimmedCount / speed), requested));
  const seam = loop ? Math.min(Math.round(sampleRate * LOOP_SEAM_SECONDS), Math.floor(resampledLen / 4)) : 0;
  const hasSeam = loop && seam >= 2;
  const loopPeriod = hasSeam ? resampledLen - seam : resampledLen;
  const trackLength = hasTimeRemap ? requested : (loop ? requested : Math.min(requested, resampledLen));

  const isStereoSpatial = position3d !== undefined && outputChannels >= 2;
  const monoAttenGain = position3d !== undefined && outputChannels < 2 ? spatialAttenuation(position3d).gain : 1;
  const stereoGains = isStereoSpatial ? computeStereoSpan(position3d) : null;
  const stereoAtten = isStereoSpatial ? spatialAttenuation(position3d) : null;
  const stereoCoeff = isStereoSpatial ? onePoleCoefficient(2200 * stereoAtten!.lowPass, sampleRate) : 0;
  const outChannels = isStereoSpatial ? 2 : sc;

  const evalRaw = (p: number, ch: number): number => {
    if (hasTimeRemap && remapConversion) {
      const localFrame = (p / sampleRate) * remapFps;
      const targetSec = resolveAnimatedProp<number>(timeRemap, localFrame, remapFps, remapConversion) ?? 0;
      const pos = Math.max(0, Math.min(source.length - 1, targetSec * sampleRate));
      const i0 = Math.floor(pos);
      const i1 = Math.min(i0 + 1, source.length - 1);
      const w = pos - i0;
      const a = source.data[i0 * sc + ch] ?? 0;
      const b = source.data[i1 * sc + ch] ?? 0;
      return a + (b - a) * w;
    }
    const rIdx = reverse ? resampledLen - 1 - p : p;
    if (speed === 1) {
      return source.data[(fromFrame + rIdx) * sc + ch] ?? 0;
    }
    const pos = rIdx * speed;
    const i0 = Math.floor(pos);
    const i1 = Math.min(i0 + 1, trimmedCount - 1);
    const w = pos - i0;
    const base0 = (fromFrame + i0) * sc + ch;
    const base1 = (fromFrame + i1) * sc + ch;
    const a = source.data[base0] ?? 0;
    const b = source.data[base1] ?? 0;
    return a + (b - a) * w;
  };

  const evalPreSpatial = (i: number, ch: number): number => {
    const p = loop ? i % loopPeriod : i;
    let s: number;
    if (hasSeam && p < seam) {
      const head = evalRaw(p, ch);
      const tail = evalRaw(loopPeriod + p, ch);
      s = tail + (head - tail) * ((p + 1) / (seam + 1));
    } else {
      s = evalRaw(p, ch);
    }
    if (fadeInFrames > 0 && i < fadeInFrames) {
      s *= i / fadeInFrames;
    }
    const fromEnd = trackLength - 1 - i;
    if (fadeOutFrames > 0 && fromEnd < fadeOutFrames) {
      s *= fromEnd / fadeOutFrames;
    }
    return s;
  };

  let spatialCursor = 0;
  let lowLeft = 0;
  let lowRight = 0;
  let cachedBuffer: AudioBuffer | null = null;

  const readBlock = (startFrame: number, frames: number, out: Float32Array): void => {
    const count = Math.max(0, Math.min(frames, trackLength - startFrame));
    if (count === 0) return;

    if (isStereoSpatial && stereoGains) {
      if (startFrame !== spatialCursor) {
        if (startFrame < spatialCursor) {
          spatialCursor = 0;
          lowLeft = 0;
          lowRight = 0;
        }
        for (let i = spatialCursor; i < startFrame; i += 1) {
          const l = evalPreSpatial(i, 0);
          const r = sc === 1 ? l : evalPreSpatial(i, 1);
          lowLeft = stereoCoeff * lowLeft + (1 - stereoCoeff) * l;
          lowRight = stereoCoeff * lowRight + (1 - stereoCoeff) * r;
        }
        spatialCursor = startFrame;
      }
      for (let f = 0; f < count; f += 1) {
        const i = startFrame + f;
        const l = evalPreSpatial(i, 0);
        const r = sc === 1 ? l : evalPreSpatial(i, 1);
        lowLeft = stereoCoeff * lowLeft + (1 - stereoCoeff) * l;
        lowRight = stereoCoeff * lowRight + (1 - stereoCoeff) * r;
        out[f * 2] = lowLeft * stereoGains.left;
        out[f * 2 + 1] = lowRight * stereoGains.right;
      }
      spatialCursor = startFrame + count;
      return;
    }

    for (let f = 0; f < count; f += 1) {
      const i = startFrame + f;
      const base = f * outChannels;
      for (let ch = 0; ch < outChannels; ch += 1) {
        out[base + ch] = evalPreSpatial(i, ch) * monoAttenGain;
      }
    }
  };

  return {
    length: trackLength,
    channels: outChannels,
    sampleRate,
    readBlock,

    hasFiniteSamples() {
      const endSample = Math.min(source.data.length, toFrame * sc);
      for (let i = Math.max(0, fromFrame * sc); i < endSample; i += 1) {
        if (!Number.isFinite(source.data[i])) return false;
      }
      return true;
    },

    hasSignal() {
      const checkFrames = hasTimeRemap ? trackLength : Math.min(trackLength, resampledLen);
      for (let i = 0; i < checkFrames; i += 1) {
        for (let ch = 0; ch < outChannels; ch += 1) {
          const val = evalPreSpatial(i, Math.min(ch, sc - 1));
          if (Math.abs(val * monoAttenGain) > 1e-6) return true;
        }
      }
      return false;
    },

    materializeBuffer() {
      if (cachedBuffer) return cachedBuffer;
      const data = new Float32Array(trackLength * outChannels);
      const chunkFrames = 4096;
      const scratch = new Float32Array(Math.min(chunkFrames, Math.max(1, trackLength)) * outChannels);
      for (let offset = 0; offset < trackLength; offset += chunkFrames) {
        const count = Math.min(chunkFrames, trackLength - offset);
        readBlock(offset, count, scratch);
        data.set(scratch.subarray(0, count * outChannels), offset * outChannels);
      }
      cachedBuffer = { sampleRate, channels: outChannels, length: trackLength, data };
      return cachedBuffer;
    },
  };
}
