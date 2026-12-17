import type { AudioBuffer } from "../audio/types.js";
import { alignSpeech } from "./audio-envelope.js";
import type { TtsEngine, TtsOptions } from "./engine.js";
import {
  phonemeCues,
  wordViseme,
  type LipSyncBuildOptions,
  type VisemeCode,
} from "./phoneme-g2p.js";
import {
  parseSsml,
  type ParsedSsml,
} from "./ssml-parser.js";

export interface SystemSpeechStep {
  readonly text: string;
  readonly pauseBeforeMs: number;
  readonly rate: number;
  readonly pitchSemitones: number;
  readonly volumeDb: number;
}

export function toSystemSpeechSteps(parsed: ParsedSsml): readonly SystemSpeechStep[] {
  return parsed.segments
    .filter((segment) => segment.text.trim().length > 0 || segment.breakBeforeMs > 0)
    .map((segment) => ({
      text: segment.text,
      pauseBeforeMs: segment.breakBeforeMs,
      rate: segment.rate,
      pitchSemitones: segment.pitchSemitones,
      volumeDb: segment.volumeDb,
    }));
}

export function visemeForWord(word: string): VisemeCode {
  return wordViseme(word);
}

export interface WordBoundary {
  readonly text: string;
  readonly startSeconds: number;
  readonly endSeconds: number;
  readonly viseme: VisemeCode | string;
  readonly phoneme?: string;
  readonly word?: string;
  readonly index?: number;
  readonly openAmount?: number;
}

export function buildWordBoundaries(
  text: string,
  startSeconds: number,
  durationSeconds: number,
  options?: LipSyncBuildOptions,
): readonly WordBoundary[] {
  return phonemeCues(text, startSeconds, durationSeconds, options);
}

export interface SsmlSpeechOptions extends TtsOptions {
  readonly engine?: TtsEngine;
  readonly sampleRate?: number;
  readonly fps?: number;
  readonly silenceThreshold?: number;
  readonly minDwellFrames?: number;
}

export interface SsmlSpeechResult {
  readonly buffer: AudioBuffer;
  readonly boundaries: readonly WordBoundary[];
  readonly parsed: ParsedSsml;
}

const DEFAULT_SAMPLE_RATE = 48000;

function silence(sampleRate: number, durationMs: number): AudioBuffer {
  const frames = Math.max(0, Math.round((durationMs / 1000) * sampleRate));
  return { sampleRate, channels: 1, length: frames, data: new Float32Array(frames) };
}

function scale(buffer: AudioBuffer, gain: number): AudioBuffer {
  if (gain === 1) return buffer;
  const data = new Float32Array(buffer.data.length);
  for (let index = 0; index < data.length; index += 1) data[index] = (buffer.data[index] ?? 0) * gain;
  return { ...buffer, data };
}

export async function synthesizeSsml(
  input: string | ParsedSsml,
  engine: TtsEngine,
  options: SsmlSpeechOptions = {},
): Promise<SsmlSpeechResult> {
  const parsed = typeof input === "string" ? parseSsml(input) : input;
  const sampleRate = options.sampleRate ?? DEFAULT_SAMPLE_RATE;
  const chunks: AudioBuffer[] = [];
  const boundaries: WordBoundary[] = [];
  let cursorSeconds = 0;

  for (const segment of parsed.segments) {
    if (segment.breakBeforeMs > 0) {
      const pause = silence(sampleRate, segment.breakBeforeMs);
      const pauseDur = pause.length / sampleRate;
      chunks.push(pause);
      if (pauseDur > 0) {
        boundaries.push({
          text: "",
          phoneme: "SIL",
          startSeconds: cursorSeconds,
          endSeconds: cursorSeconds + pauseDur,
          viseme: "rest",
          index: 0,
          openAmount: 0,
        });
      }
      cursorSeconds += pauseDur;
    }
    if (segment.text.trim().length > 0) {
      const synthesized = await engine.synthesize(segment.text, {
        ...options,
        voice: options.voice ?? parsed.voice,
        language: options.language ?? parsed.language,
        speed: (options.speed ?? 1) * segment.rate,
        pitch: segment.pitchSemitones,
      });
      const voiced = scale(synthesized, 10 ** (segment.volumeDb / 20));
      const duration = voiced.length / voiced.sampleRate;
      const g2pCues = buildWordBoundaries(segment.text, cursorSeconds, duration, {
        fps: options.fps,
        minDwellFrames: options.minDwellFrames,
      });
      let maxSample = 0;
      for (let i = 0; i < voiced.length; i += 1) {
        const abs = Math.abs(voiced.data[i] ?? 0);
        if (abs > maxSample) {
          maxSample = abs;
          if (maxSample > 1e-4) break;
        }
      }
      if (maxSample > 1e-4) {
        const localCues = buildWordBoundaries(segment.text, 0, duration, {
          fps: options.fps,
          minDwellFrames: options.minDwellFrames,
        });
        const aligned = alignSpeech(localCues, voiced, {
          fps: options.fps,
          silenceThreshold: options.silenceThreshold,
          minDwellFrames: options.minDwellFrames,
        });
        for (const cue of aligned) {
          boundaries.push({
            ...cue,
            startSeconds: cue.startSeconds + cursorSeconds,
            endSeconds: cue.endSeconds + cursorSeconds,
          });
        }
      } else {
        boundaries.push(...g2pCues);
      }
      chunks.push(voiced);
      cursorSeconds += duration;
    }
    if (segment.breakAfterMs > 0) {
      const pause = silence(sampleRate, segment.breakAfterMs);
      const pauseDur = pause.length / sampleRate;
      chunks.push(pause);
      if (pauseDur > 0) {
        boundaries.push({
          text: "",
          phoneme: "SIL",
          startSeconds: cursorSeconds,
          endSeconds: cursorSeconds + pauseDur,
          viseme: "rest",
          index: 0,
          openAmount: 0,
        });
      }
      cursorSeconds += pauseDur;
    }
  }

  if (chunks.length === 0) {
    return { buffer: silence(sampleRate, 0), boundaries, parsed };
  }

  const totalFrames = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const data = new Float32Array(totalFrames);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk.data.subarray(0, chunk.length), offset);
    offset += chunk.length;
  }
  return {
    buffer: { sampleRate, channels: 1, length: totalFrames, data },
    boundaries,
    parsed,
  };
}
