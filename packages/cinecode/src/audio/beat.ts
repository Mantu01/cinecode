import type { SKRSContext2D } from "@napi-rs/canvas";
import type { AudioClip, Composition, SoundClip } from "../core/types/index.js";
import type { MediaCache } from "../media/cache.js";
import { decodeAudio } from "./decode.js";
import { fft, hannWindow, magnitude, toMonoSignal } from "./fft.js";
import type { AudioBuffer } from "./types.js";

export interface OnsetEvent {
  readonly time: number;
  readonly strength: number;
}

export interface OnsetOptions {
  readonly hopSize?: number;
  readonly windowSize?: number;
  readonly thresholdMultiplier?: number;
}

export interface BeatEvent {
  readonly time: number;
  readonly intensity: number;
}

export interface TempoResult {
  readonly bpm: number;
  readonly confidence: number;
  readonly beats: readonly BeatEvent[];
  readonly phaseOffset: number;
}

export interface TempoOptions {
  readonly minBpm?: number;
  readonly maxBpm?: number;
}

export interface BeatInfo {
  readonly bpm: number;
  readonly beats: readonly { readonly time: number; readonly intensity: number }[];
  readonly confidence: number;
  getPhaseAt(time: number): number;
  isOnBeatAt(time: number, toleranceMs?: number): boolean;
}

export interface BeatMarkerStyle {
  readonly color?: string;
  readonly downbeatColor?: string;
  readonly height?: number;
  readonly y?: number;
  readonly playheadTime?: number;
}

export function detectOnsets(buffer: AudioBuffer, options: OnsetOptions = {}): OnsetEvent[] {
  const hopSize = Math.max(64, options.hopSize ?? 512);
  const windowSize = Math.max(hopSize, options.windowSize ?? 2048);
  const multiplier = options.thresholdMultiplier ?? 1.5;
  const signal = toMonoSignal(buffer);
  const window = hannWindow(windowSize);
  const spectrumSize = windowSize / 2;
  const previous = new Float32Array(spectrumSize);
  const flux: number[] = [];
  const times: number[] = [];

  for (let start = 0; start + windowSize <= signal.length; start += hopSize) {
    const frame = new Float32Array(windowSize);
    for (let i = 0; i < windowSize; i += 1) frame[i] = (signal[start + i] ?? 0) * window[i]!;
    const spectrum = magnitude(fft(frame));
    let sum = 0;
    for (let bin = 0; bin < spectrumSize; bin += 1) {
      const difference = (spectrum[bin] ?? 0) - (previous[bin] ?? 0);
      if (difference > 0) sum += difference;
    }
    flux.push(sum);
    times.push((start + windowSize / 2) / buffer.sampleRate);
    previous.set(spectrum);
  }

  if (flux.length === 0) return [];
  const mean = flux.reduce((sum, value) => sum + value, 0) / flux.length;
  const variance = flux.reduce((sum, value) => sum + (value - mean) ** 2, 0) / flux.length;
  const threshold = mean + Math.sqrt(variance) * multiplier;

  const onsets: OnsetEvent[] = [];
  for (let i = 1; i < flux.length - 1; i += 1) {
    const value = flux[i]!;
    if (value <= threshold || value < flux[i - 1]! || value < flux[i + 1]!) continue;
    onsets.push({ time: times[i]!, strength: value });
  }
  return onsets;
}

export function onsetEnergyEnvelope(buffer: AudioBuffer, hopSize = 512): Float32Array {
  const signal = toMonoSignal(buffer);
  const frames = Math.floor(signal.length / hopSize);
  const envelope = new Float32Array(frames);
  for (let frame = 0; frame < frames; frame += 1) {
    let sum = 0;
    for (let i = 0; i < hopSize; i += 1) {
      const value = signal[frame * hopSize + i] ?? 0;
      sum += value * value;
    }
    envelope[frame] = Math.sqrt(sum / hopSize);
  }
  return envelope;
}

function alignBeats(onsets: readonly OnsetEvent[], bpm: number, phaseOffset: number, lastTime: number): BeatEvent[] {
  const period = 60 / bpm;
  if (period <= 0) return [];
  const beats: BeatEvent[] = [];
  for (let time = phaseOffset; time <= lastTime + period; time += period) {
    let intensity = 0;
    for (const onset of onsets) {
      if (Math.abs(onset.time - time) <= period * 0.25) intensity = Math.max(intensity, onset.strength);
    }
    beats.push({ time: Math.max(0, time - period), intensity });
  }
  return beats;
}

export function estimateTempo(onsets: readonly OnsetEvent[], _sampleRate: number, options: TempoOptions = {}): TempoResult {
  const minBpm = options.minBpm ?? 60;
  const maxBpm = options.maxBpm ?? 190;
  if (onsets.length < 2) return { bpm: 0, confidence: 0, beats: [], phaseOffset: 0 };

  const intervals: number[] = [];
  for (let i = 1; i < onsets.length; i += 1) {
    const interval = onsets[i]!.time - onsets[i - 1]!.time;
    if (interval > 0.05 && interval < 2) intervals.push(interval);
  }
  if (intervals.length === 0) return { bpm: 0, confidence: 0, beats: [], phaseOffset: 0 };

  const histogram = new Map<number, number>();
  for (const interval of intervals) {
    const bucket = Math.round(60 / interval / 2) * 2;
    histogram.set(bucket, (histogram.get(bucket) ?? 0) + 1);
  }
  let bestBpm = 0;
  let bestCount = 0;
  for (const [bpm, count] of histogram) {
    if (bpm >= minBpm && bpm <= maxBpm && count > bestCount) {
      bestCount = count;
      bestBpm = bpm;
    }
  }
  if (bestBpm === 0) {
    const sorted = [...histogram.entries()].sort((left, right) => right[1] - left[1]);
    bestBpm = Math.max(minBpm, Math.min(maxBpm, sorted[0]?.[0] ?? 120));
    bestCount = sorted[0]?.[1] ?? 0;
  }

  const period = 60 / bestBpm;
  const phaseOffset = ((onsets[0]!.time % period) + period) % period;
  const beats = alignBeats(onsets, bestBpm, phaseOffset, onsets[onsets.length - 1]!.time);
  return { bpm: bestBpm, confidence: Math.min(1, bestCount / Math.max(1, intervals.length)), beats, phaseOffset };
}

export function tapTempo(timestamps: readonly number[]): number {
  if (timestamps.length < 2) return 0;
  const intervals: number[] = [];
  for (let i = 1; i < timestamps.length; i += 1) {
    const interval = timestamps[i]! - timestamps[i - 1]!;
    if (interval > 0) intervals.push(interval);
  }
  if (intervals.length === 0) return 0;
  intervals.sort((left, right) => left - right);
  return Math.round(60 / intervals[Math.floor(intervals.length / 2)]!);
}

export class BeatTracker {
  readonly bpm: number;
  readonly beats: readonly BeatEvent[];
  readonly confidence: number;
  private readonly period: number;
  private readonly phaseOffset: number;

  constructor(tempo: TempoResult) {
    this.bpm = tempo.bpm;
    this.beats = tempo.beats;
    this.confidence = tempo.confidence;
    this.period = tempo.bpm > 0 ? 60 / tempo.bpm : 0;
    this.phaseOffset = tempo.phaseOffset;
  }

  get isActive(): boolean {
    return this.period > 0;
  }

  getCurrentBeatPhase(time: number): number {
    if (this.period <= 0) return 0;
    const position = ((time - this.phaseOffset) / this.period) % 1;
    return position < 0 ? position + 1 : position;
  }

  nearestBeat(time: number): number {
    if (this.period <= 0) return time;
    return this.phaseOffset + Math.round((time - this.phaseOffset) / this.period) * this.period;
  }

  getBeatDelta(time: number): number {
    return time - this.nearestBeat(time);
  }

  isOnBeat(time: number, toleranceMs = 40): boolean {
    if (this.beats.length > 0) {
      return this.beats.some((beat) => Math.abs(beat.time - time) * 1000 <= toleranceMs);
    }
    return Math.abs(this.getBeatDelta(time)) * 1000 <= toleranceMs;
  }

  beatIndexAt(time: number): number {
    return this.period <= 0 ? 0 : Math.floor((time - this.phaseOffset) / this.period);
  }

  beatTimeAt(index: number): number {
    return this.phaseOffset + index * this.period;
  }
}

const analysisCache = new Map<string, BeatInfo>();

export async function renderBeatInfo(
  clips: readonly (AudioClip | SoundClip)[],
  composition: Composition,
  cache?: MediaCache,
): Promise<BeatInfo> {
  const key = `${composition.name}:${clips.length}:${clips.map((clip) => "src" in clip ? clip.src : clip.ref).join(",")}`;
  const cached = analysisCache.get(key);
  if (cached) return cached;

  const onsets: OnsetEvent[] = [];
  const sampleRate = composition.audio?.sampleRate ?? 48000;
  for (const clip of clips) {
    if (!("src" in clip) || typeof clip.src !== "string" || clip.src.length === 0) continue;
    try {
      const decoded = await decodeAudio(clip.src, { cache, targetSampleRate: sampleRate, targetChannels: 1 });
      onsets.push(...detectOnsets(decoded.buffer));
    // Note: handled: best-effort operation; failure is non-fatal
    } catch {
      void 0;
    }
  }

  const tempo = estimateTempo(onsets, sampleRate);
  const tracker = new BeatTracker(tempo);
  const info: BeatInfo = {
    bpm: tempo.bpm,
    beats: tempo.beats,
    confidence: tempo.confidence,
    getPhaseAt: (time) => tracker.getCurrentBeatPhase(time),
    isOnBeatAt: (time, toleranceMs) => tracker.isOnBeat(time, toleranceMs),
  };
  analysisCache.set(key, info);
  return info;
}

export function clearBeatCache(): void {
  analysisCache.clear();
}

export function drawBeatMarkers(
  ctx: SKRSContext2D,
  beatInfo: BeatInfo,
  width: number,
  height: number,
  style: BeatMarkerStyle = {},
): void {
  const duration = beatInfo.beats.length > 0 ? Math.max(...beatInfo.beats.map((beat) => beat.time)) + 0.01 : 1;
  const markerHeight = style.height ?? 18;
  const y = style.y ?? height - markerHeight - 8;
  for (let index = 0; index < beatInfo.beats.length; index += 1) {
    const beat = beatInfo.beats[index]!;
    const x = (beat.time / duration) * width;
    const downbeat = index % 4 === 0;
    ctx.save();
    ctx.fillStyle = downbeat ? (style.downbeatColor ?? "#f5b544") : (style.color ?? "#8a8781");
    ctx.globalAlpha = 0.35 + Math.min(0.65, beat.intensity / 255 + 0.35);
    ctx.fillRect(x, y, downbeat ? 3 : 1.5, markerHeight);
    ctx.restore();
  }
  if (style.playheadTime !== undefined) {
    const x = (style.playheadTime / duration) * width;
    ctx.save();
    ctx.strokeStyle = "#ffffff";
    ctx.globalAlpha = 0.6;
    ctx.beginPath();
    ctx.moveTo(x, y - 4);
    ctx.lineTo(x, y + markerHeight + 4);
    ctx.stroke();
    ctx.restore();
  }
}
