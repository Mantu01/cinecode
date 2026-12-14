import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  alignBoundariesWithAudioEnvelope,
  analyzeAudioEnvelope,
  buildPhonemeBoundaries,
  sampleLipSyncCurve,
  type AudioEnvelopeWindow,
  type LipSyncSample,
  type PhonemeVisemeCue,
  type VisemeCode,
  type WordBoundary,
} from "cinecode";
import { decodeAudioFile } from "cinecode/audio";
import { getBinaryConfig, setBinaryConfig } from "cinecode/binary";
import { FPS } from "../theme.ts";
import { SPEECH_CUES } from "./script-cues.ts";

export interface LipSyncAnalysis {
  readonly alignedCues: readonly PhonemeVisemeCue[];
  readonly envelope: readonly AudioEnvelopeWindow[];
  readonly durationSeconds: number;
  readonly maxRms: number;
}

export interface EvaluatedLipSync {
  readonly current: LipSyncSample;
  readonly next: LipSyncSample;
  readonly blend: number;
  readonly viseme: VisemeCode;
  readonly openAmount: number;
  readonly rms: number;
  readonly smoothedRms: number;
  readonly peak: number;
  readonly zeroCrossingRate: number;
  readonly isSilent: boolean;
}

const DEFAULT_SAMPLE_RATE = 22050;
const SILENCE_THRESHOLD = 0.014;
const COARTICULATION_WINDOW = 0.055;

let cachedAnalysisPromise: Promise<LipSyncAnalysis> | null = null;

function resolveAudioPath(): string {
  if (process.env.CINECODE_MEDIA_DIR) {
    const candidate = resolve(process.env.CINECODE_MEDIA_DIR, "SQL-NULL.m4a");
    if (existsSync(candidate)) return candidate;
  }
  const moduleDir = dirname(fileURLToPath(import.meta.url));
  return resolve(moduleDir, "../../media/SQL-NULL.m4a");
}

function buildRawWordBoundaries(): readonly WordBoundary[] {
  const list: WordBoundary[] = [];
  for (let i = 0; i < SPEECH_CUES.length; i += 1) {
    const cue = SPEECH_CUES[i]!;
    const duration = Math.max(0.08, cue.end - cue.start);
    const cues = buildPhonemeBoundaries(cue.phonetic, cue.start, duration, {
      fps: FPS,
      minDwellFrames: 2,
      coalesceDuplicates: true,
    });
    for (let j = 0; j < cues.length; j += 1) {
      const item = cues[j]!;
      list.push({
        text: item.text,
        startSeconds: item.startSeconds,
        endSeconds: item.endSeconds,
        viseme: item.viseme,
        phoneme: item.phoneme,
        word: item.word,
      } as WordBoundary);
    }
  }
  return list;
}

export function getLipSyncAnalysis(): Promise<LipSyncAnalysis> {
  if (!cachedAnalysisPromise) {
    cachedAnalysisPromise = computeLipSyncAnalysis();
  }
  return cachedAnalysisPromise;
}

async function computeLipSyncAnalysis(): Promise<LipSyncAnalysis> {
  const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  const existingBin = getBinaryConfig();
  if (!existingBin.root) {
    setBinaryConfig({ ...existingBin, root: projectRoot });
  }
  const audioPath = resolveAudioPath();
  const decoded = await decodeAudioFile(audioPath, {
    targetSampleRate: DEFAULT_SAMPLE_RATE,
    targetChannels: 1,
  });
  const envelope = analyzeAudioEnvelope(decoded.buffer, {
    fps: FPS,
    silenceThreshold: SILENCE_THRESHOLD,
  });
  const rawBoundaries = buildRawWordBoundaries();
  const alignedCues = alignBoundariesWithAudioEnvelope(rawBoundaries, decoded.buffer, {
    fps: FPS,
    silenceThreshold: SILENCE_THRESHOLD,
    minDwellFrames: 2,
  });
  let maxRms = 0.01;
  for (let i = 0; i < envelope.length; i += 1) {
    const w = envelope[i]!;
    if (w.rms > maxRms) maxRms = w.rms;
  }
  return {
    alignedCues,
    envelope,
    durationSeconds: decoded.duration,
    maxRms,
  };
}

function sampleEnvelopeAt(analysis: LipSyncAnalysis, timeSeconds: number): {
  readonly rms: number;
  readonly smoothedRms: number;
  readonly peak: number;
  readonly zeroCrossingRate: number;
  readonly isSilent: boolean;
} {
  const env = analysis.envelope;
  if (env.length === 0) {
    return { rms: 0, smoothedRms: 0, peak: 0, zeroCrossingRate: 0, isSilent: true };
  }
  const idx = Math.max(0, Math.min(env.length - 1, Math.floor(timeSeconds * FPS)));
  const current = env[idx]!;
  let sum = 0;
  let weightSum = 0;
  for (let d = -2; d <= 2; d += 1) {
    const k = idx + d;
    if (k < 0 || k >= env.length) continue;
    const w = d === 0 ? 0.4 : Math.abs(d) === 1 ? 0.22 : 0.08;
    sum += env[k]!.rms * w;
    weightSum += w;
  }
  const smoothedRms = weightSum > 0 ? sum / weightSum : current.rms;
  return {
    rms: current.rms / analysis.maxRms,
    smoothedRms: smoothedRms / analysis.maxRms,
    peak: current.peak,
    zeroCrossingRate: current.zeroCrossingRate,
    isSilent: current.isSilent,
  };
}

function smoothStep(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

export function evaluateLipSyncAt(analysis: LipSyncAnalysis, timeSeconds: number): EvaluatedLipSync {
  const t = Math.max(0, timeSeconds);
  const cues = analysis.alignedCues as unknown as readonly WordBoundary[];
  const current = sampleLipSyncCurve(cues, t);
  const env = sampleEnvelopeAt(analysis, t);

  const curBoundary = current.boundaryIndex >= 0 ? analysis.alignedCues[current.boundaryIndex] : undefined;
  let nextSample = current;
  let blend = 0;

  if (curBoundary) {
    const rem = curBoundary.endSeconds - t;
    if (rem >= 0 && rem < COARTICULATION_WINDOW) {
      const lookahead = sampleLipSyncCurve(cues, curBoundary.endSeconds + 0.004);
      nextSample = lookahead;
      blend = smoothStep(1 - rem / COARTICULATION_WINDOW) * 0.5;
    }
  } else {
    const upcoming = sampleLipSyncCurve(cues, t + COARTICULATION_WINDOW);
    if (upcoming.viseme !== "rest") {
      nextSample = upcoming;
      blend = 0.22;
    }
  }

  const rawOpen = current.openAmount * (1 - blend) + nextSample.openAmount * blend;
  const openAmount = env.isSilent
    ? rawOpen * 0.12
    : Math.max(rawOpen * 0.72, Math.min(1, rawOpen * 0.68 + env.smoothedRms * 0.42));

  return {
    current,
    next: nextSample,
    blend,
    viseme: current.viseme,
    openAmount,
    rms: env.rms,
    smoothedRms: env.smoothedRms,
    peak: env.peak,
    zeroCrossingRate: env.zeroCrossingRate,
    isSilent: env.isSilent,
  };
}
