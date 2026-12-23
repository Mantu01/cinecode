import type { AudioBuffer } from "../audio/types.js";
import type { TtsClip } from "../core/types/clips.js";
import { createError, ErrorCode } from "../errors/index.js";
import type { PhonemeVisemeCue } from "./phoneme-g2p.js";
import { isSsml } from "./ssml-parser.js";
import { synthesizeSsml } from "./ssml-speech.js";
import { systemTts } from "./system.js";
import { createVoiceCache } from "./voice-cache.js";

export type TtsEngineName = "system" | string;

export interface TtsOptions {
  readonly speed?: number;
  readonly pitch?: number;
  readonly volume?: number;
  readonly language?: string;
  readonly voice?: string;
  readonly cacheDir?: string;
}

export interface TtsVoice {
  readonly name: string;
  readonly language: string;
  readonly gender?: "male" | "female";
}

export interface TtsEngine {
  readonly name: string;
  synthesize(text: string, options: TtsOptions): Promise<AudioBuffer>;
  getVoices(): Promise<readonly TtsVoice[]>;
  readonly available: boolean;
}

const synthesisCache = new Map<string, AudioBuffer>();

export function ttsEngine(name: TtsEngineName = "system"): TtsEngine {
  if (name === "system") return systemTts();
  throw createError(ErrorCode.CC5401, {
    engine: name,
    reason: `Engine '${name}' is not available offline in core package.`,
  });
}

export function clearTtsCache(): void {
  synthesisCache.clear();
}

export async function synthesizeTts(
  clip: TtsClip,
  synthesizeOptions: { readonly cacheDir?: string; readonly deterministic?: boolean } = {},
): Promise<AudioBuffer> {
  const engineName: TtsEngineName = clip.engine ?? "system";
  if (engineName !== "system") {
    throw createError(ErrorCode.CC5401, {
      engine: engineName,
      reason: `Engine '${engineName}' is not available offline in core package.`,
    });
  }

  const key = `${engineName}|${clip.voice ?? ""}|${clip.speed ?? 1}|${clip.pitch ?? 0}|${clip.language ?? "en-US"}|${clip.text}`;
  const cached = synthesisCache.get(key);
  if (cached) return cached;

  const voiceCache = synthesizeOptions.cacheDir ? createVoiceCache(synthesizeOptions.cacheDir) : null;
  if (voiceCache) {
    const persisted = await voiceCache.getWithMeta(key);
    if (persisted && persisted.buffer.byteLength > 0 && persisted.buffer.byteLength % 4 === 0) {
      const aligned = persisted.buffer.byteOffset % 4 === 0 ? persisted.buffer : Buffer.from(persisted.buffer);
      const data = new Float32Array(aligned.buffer, aligned.byteOffset, aligned.byteLength / 4);
      const buffer: AudioBuffer = { sampleRate: persisted.sampleRate, channels: 1, length: data.length, data };
      if (synthesisCache.size >= 64) synthesisCache.clear();
      synthesisCache.set(key, buffer);
      return buffer;
    }
  }

  const clipMeta = clip as unknown as { readonly audioSrc?: string; readonly phoneme?: unknown; readonly visemes?: unknown };
  if (synthesizeOptions.deterministic === true && !clipMeta.audioSrc && !clipMeta.phoneme && !clipMeta.visemes) {
    throw createError(
      ErrorCode.CC5401,
      {
        engine: engineName,
        reason: "uncached system TTS produces non-deterministic audio across operating systems under --deterministic",
      },
      { fixHint: "Pre-render TTS once to populate the project voice cache, provide audioSrc, or omit --deterministic." },
    );
  }

  const options: TtsOptions = {
    speed: clip.speed,
    pitch: clip.pitch,
    language: clip.language,
    voice: clip.voice,
    volume: clip.volume,
    cacheDir: synthesizeOptions.cacheDir,
  };

  const engine = systemTts(process.platform, { cacheDir: synthesizeOptions.cacheDir });
  const buffer = isSsml(clip.text)
    ? (await synthesizeSsml(clip.text, engine, options)).buffer
    : await engine.synthesize(clip.text, options);

  if (voiceCache) {
    const rawBytes = Buffer.from(buffer.data.buffer, buffer.data.byteOffset, buffer.data.byteLength);
    await voiceCache.set(key, rawBytes, undefined, buffer.sampleRate).catch(() => undefined);
  }
  if (synthesisCache.size >= 64) synthesisCache.clear();
  synthesisCache.set(key, buffer);
  return buffer;
}

export function dwellVisemes(
  cues: readonly PhonemeVisemeCue[],
  fps = 24,
  minFrames = 2,
  coalesceDuplicates = true,
): readonly PhonemeVisemeCue[] {
  if (cues.length === 0) return [];
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 24;
  const minDur = Math.max(1 / safeFps, Math.max(1, minFrames) / safeFps);

  let working = cues.map((cue) => ({ ...cue }));
  if (coalesceDuplicates) {
    const merged: PhonemeVisemeCue[] = [];
    for (const cue of working) {
      const prev = merged[merged.length - 1];
      if (prev && prev.viseme === cue.viseme && Math.abs(prev.endSeconds - cue.startSeconds) < 1e-6) {
        merged[merged.length - 1] = {
          ...prev,
          text: prev.text === cue.text || cue.viseme === "rest" ? prev.text : `${prev.text}${cue.text}`,
          endSeconds: cue.endSeconds,
        };
      } else {
        merged.push(cue);
      }
    }
    working = merged;
  }

  const out: PhonemeVisemeCue[] = [];
  for (let i = 0; i < working.length; i++) {
    const current = working[i]!;
    const duration = current.endSeconds - current.startSeconds;
    if (duration + 1e-9 >= minDur || working.length === 1) {
      out.push(current);
      continue;
    }
    const prev = out[out.length - 1];
    const next = working[i + 1];
    if (current.viseme !== "rest" && next && next.viseme !== "rest" && current.endSeconds - current.startSeconds < minDur) {
      const needed = minDur - duration;
      const availableNext = next.endSeconds - next.startSeconds;
      if (availableNext - needed >= minDur) {
        working[i + 1] = { ...next, startSeconds: current.startSeconds + minDur };
        out.push({ ...current, endSeconds: current.startSeconds + minDur });
        continue;
      }
    }
    if (prev && (prev.openAmount >= current.openAmount || !next)) {
      out[out.length - 1] = { ...prev, endSeconds: current.endSeconds };
    } else if (next) {
      working[i + 1] = { ...next, startSeconds: current.startSeconds };
    } else {
      out.push(current);
    }
  }
  return out;
}
