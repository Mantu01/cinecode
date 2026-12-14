import {
  buildPhonemeBoundaries,
  dominantVisemeForWord,
  type LipSyncBuildOptions,
  type VisemeCode,
} from "./phoneme-g2p.js";
import type { ParsedSsml, SsmlSegment } from "./ssml-parser.js";

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function segmentToEdgeSsmlMarkup(segment: SsmlSegment): string {
  let markup = escapeXml(segment.text);
  if (segment.phoneme && segment.phoneme.ph.length > 0) {
    markup = `<phoneme alphabet="${escapeXml(segment.phoneme.alphabet)}" ph="${escapeXml(segment.phoneme.ph)}">${markup}</phoneme>`;
  }
  if (segment.emphasis !== "none") {
    markup = `<emphasis level="${segment.emphasis}">${markup}</emphasis>`;
  }
  const rate = Math.round(segment.rate * 100);
  markup = `<prosody rate="${rate}%" pitch="${segment.pitchSemitones >= 0 ? "+" : ""}${segment.pitchSemitones.toFixed(1)}st" volume="${segment.volumeDb >= 0 ? "+" : ""}${segment.volumeDb.toFixed(1)}dB">${markup}</prosody>`;
  if (segment.breakBeforeMs > 0) {
    markup = `<break time="${Math.round(segment.breakBeforeMs)}ms"/>${markup}`;
  }
  if (segment.breakAfterMs > 0) {
    markup = `${markup}<break time="${Math.round(segment.breakAfterMs)}ms"/>`;
  }
  return markup;
}

export function buildEdgeSsml(parsed: ParsedSsml): string {
  const body = parsed.segments.map(segmentToEdgeSsmlMarkup).join("");
  const voiceAttribute = parsed.voice ? ` voice="${escapeXml(parsed.voice)}"` : "";
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${escapeXml(parsed.language)}"${voiceAttribute}>${body}</speak>`;
}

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
  return dominantVisemeForWord(word);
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
  return buildPhonemeBoundaries(text, startSeconds, durationSeconds, options);
}
