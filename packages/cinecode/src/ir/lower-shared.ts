import type { AnyTrack, AudioClip, EffectRef, KeyframeTrack, SoundClip, TimelineMarker, TtsClip, VisualClip } from "../core/types/index.js";
import { parseTimeInput } from "../core/time-input.js";
import { createError, ErrorCode } from "../errors/index.js";
import type { AirDocument, AirTimeValue, AirTrack } from "./schema.js";

export function parseAirSec(val: unknown, fps: number, pointer: string): number | undefined {
  if (val === undefined) return undefined;
  if (typeof val === "number") return Number.isFinite(val) ? val : undefined;
  if (typeof val !== "string") return undefined;
  const parsed = parseTimeInput(val, fps);
  if (!parsed.ok) {
    throw createError(ErrorCode.CC1305, { pointer, reason: `invalid time "${val}": ${parsed.error}` });
  }
  return parsed.time.seconds;
}

export function resolveAirSeconds(val: unknown, fps: number, fallback: number): number {
  return parseAirSec(val, fps, "/") ?? fallback;
}

export interface LowerableEffectRef {
  readonly name: string;
  readonly enabled?: boolean;
  readonly from?: AirTimeValue;
  readonly to?: AirTimeValue;
  readonly params?: Record<string, unknown>;
  readonly keyframes?: Readonly<
    Record<string, readonly { readonly at: AirTimeValue; readonly value: unknown; readonly easing?: string }[]>
  >;
}

export function lowerEffects(
  effects: readonly LowerableEffectRef[] | undefined,
  fps: number,
): readonly EffectRef[] | undefined {
  if (!effects) return undefined;
  return effects.map((effect) => {
    if (!effect.keyframes) return effect as EffectRef;
    const loweredMap: Record<string, KeyframeTrack<unknown>> = {};
    for (const [prop, entries] of Object.entries(effect.keyframes)) {
      loweredMap[prop] = entries.map((e) =>
        e.easing !== undefined
          ? ([resolveAirSeconds(e.at, fps, 0), e.value, e.easing] as const)
          : ([resolveAirSeconds(e.at, fps, 0), e.value] as const),
      );
    }
    return { ...effect, keyframes: loweredMap } as EffectRef;
  });
}

export function lowerTimeRemap(
  raw: readonly { readonly at: AirTimeValue; readonly value: unknown; readonly easing?: string }[] | undefined,
  fps: number,
): KeyframeTrack<number> | undefined {
  if (!raw || raw.length === 0) return undefined;
  return raw.map((e) =>
    e.easing !== undefined
      ? ([resolveAirSeconds(e.at, fps, 0), Number(e.value), e.easing] as const)
      : ([resolveAirSeconds(e.at, fps, 0), Number(e.value)] as const),
  );
}

export function lowerAirMarkers(rawMarkers: AirDocument["markers"], fps: number): TimelineMarker[] | undefined {
  if (!rawMarkers) return undefined;
  if (Array.isArray(rawMarkers)) {
    return rawMarkers.map((m) => ({
      ...(m.id !== undefined ? { id: m.id } : {}),
      ...(m.frame !== undefined
        ? { frame: m.frame, time: m.frame / fps }
        : m.time !== undefined
          ? { time: resolveAirSeconds(m.time, fps, 0) }
          : { time: 0 }),
      label: m.label,
      ...(m.color !== undefined ? { color: m.color } : {}),
      ...(m.note !== undefined ? { note: m.note } : {}),
    }));
  }
  return Object.entries(rawMarkers).map(([k, v]) => ({
    id: k,
    time: resolveAirSeconds(v, fps, 0),
    label: k,
  }));
}

export function lowerAirTrackList(
  tr: AirTrack,
  visualClips: VisualClip[],
  audioClips: (AudioClip | SoundClip | TtsClip)[],
  makeVisualTrack: (id: string, clips: VisualClip[], opts: Record<string, unknown>) => AnyTrack,
): AnyTrack[] {
  const shared = {
    ...(tr.parentTrackId !== undefined ? { parentTrackId: tr.parentTrackId } : {}),
    ...(tr.compositing !== undefined ? { compositing: tr.compositing } : {}),
    ...(tr.blendMode !== undefined ? { blendMode: tr.blendMode } : {}),
    ...(tr.blend !== undefined ? { blend: tr.blend } : {}),
    ...(tr.visible !== undefined ? { visible: tr.visible } : {}),
    ...(tr.solo !== undefined ? { solo: tr.solo } : {}),
    ...(tr.locked !== undefined ? { locked: tr.locked } : {}),
    ...(tr.muted !== undefined ? { muted: tr.muted } : {}),
    ...(tr.trackMatte !== undefined ? { trackMatte: tr.trackMatte } : {}),
    ...(tr.timeStep !== undefined ? { timeStep: tr.timeStep } : {}),
    ...(tr.holdFrames !== undefined ? { holdFrames: tr.holdFrames } : {}),
    ...(tr.timeScale !== undefined ? { timeScale: tr.timeScale } : {}),
    ...(tr.loop !== undefined ? { loop: tr.loop } : {}),
    ...(tr.depth !== undefined ? { depth: tr.depth } : {}),
    ...(tr.parallax !== undefined ? { parallax: tr.parallax } : {}),
  };
  if (tr.kind === "folder") {
    return [{ id: tr.id, name: tr.id, kind: "folder", ...(tr.opacity !== undefined ? { opacity: tr.opacity } : {}), ...shared, clips: [] } as AnyTrack];
  }
  if (tr.kind === "audio") {
    return [{ id: tr.id, name: tr.id, kind: "audio", ...shared, ...(tr.volume !== undefined ? { volume: tr.volume } : {}), ...(tr.busId !== undefined ? { busId: tr.busId } : {}), clips: audioClips } as AnyTrack];
  }
  if (tr.kind === "subtitle") {
    return [{ id: tr.id, name: tr.id, kind: "subtitle", ...shared, clips: visualClips } as AnyTrack];
  }
  const out: AnyTrack[] = [];
  if (visualClips.length > 0 || audioClips.length === 0) {
    out.push(
      makeVisualTrack(tr.id, visualClips, {
        ...(tr.opacity !== undefined ? { opacity: tr.opacity } : {}),
        ...(tr.kind === "video" ? { kind: "video" } : {}),
        ...shared,
      }),
    );
  }
  if (audioClips.length > 0) {
    const audioId = visualClips.length > 0 ? `${tr.id}-audio` : tr.id;
    out.push({ id: audioId, name: audioId, kind: "audio", ...shared, ...(tr.volume !== undefined ? { volume: tr.volume } : {}), ...(tr.busId !== undefined ? { busId: tr.busId } : {}), clips: audioClips } as AnyTrack);
  }
  return out;
}
