import type { AudioBuffer } from "../audio/types.js";
import type { TtsClip } from "../core/types/clips.js";
import { createSystemTtsEngine } from "./system.js";
import type { TtsEngine, TtsOptions } from "./engine.js";
import { isSsml } from "./ssml-parser.js";
import { synthesizeSsml } from "./ssml-speech.js";
import { createVoiceCache } from "./voice-cache.js";
import { createError, ErrorCode } from "../errors/index.js";

export type TtsEngineName = "system" | string;

const synthesisCache = new Map<string, AudioBuffer>();

export function createTtsEngine(name: TtsEngineName = "system"): TtsEngine {
  if (name === "system") {
    return createSystemTtsEngine();
  }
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
    const persisted = await voiceCache.get(key);
    if (persisted && persisted.byteLength > 0 && persisted.byteLength % 4 === 0) {
      const aligned = persisted.byteOffset % 4 === 0 ? persisted : Buffer.from(persisted);
      const data = new Float32Array(aligned.buffer, aligned.byteOffset, aligned.byteLength / 4);
      const buffer: AudioBuffer = { sampleRate: 48000, channels: 1, length: data.length, data };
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

  const engine = createSystemTtsEngine(process.platform, { cacheDir: synthesizeOptions.cacheDir });
  const buffer = isSsml(clip.text)
    ? (await synthesizeSsml(clip.text, engine, options)).buffer
    : await engine.synthesize(clip.text, options);

  if (voiceCache) {
    const rawBytes = Buffer.from(buffer.data.buffer, buffer.data.byteOffset, buffer.data.byteLength);
    await voiceCache.set(key, rawBytes).catch(() => undefined);
  }
  if (synthesisCache.size >= 64) synthesisCache.clear();
  synthesisCache.set(key, buffer);
  return buffer;
}
