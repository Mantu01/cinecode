import type { AudioClip, SoundClip, TtsClip, VisualClip, SubtitleClip } from "./clips.js";
import type { BlendMode } from "./visual.js";

export type TrackKind = "visual" | "video" | "audio" | "subtitle" | "folder";

export type FolderCompositingMode = "passthrough" | "isolated";

export type TrackMatteMode = "alpha" | "alpha-inverted" | "luma" | "luma-inverted";

export interface TrackMatteSpec {
  readonly trackId: string;
  readonly mode: TrackMatteMode;
}

export interface TrackProps {
  readonly id?: string;
  readonly name?: string;
  readonly parentTrackId?: string;
  readonly compositing?: FolderCompositingMode;
  readonly blendMode?: BlendMode;
  readonly muted?: boolean;
  readonly visible?: boolean;
  readonly solo?: boolean;
  readonly locked?: boolean;
  readonly opacity?: number;
  readonly blend?: BlendMode;
  readonly volume?: number;
  readonly busId?: string;
  readonly trackMatte?: TrackMatteSpec;
  readonly timeStep?: number;
  readonly holdFrames?: number;
  readonly timeScale?: number;
  readonly loop?: boolean | "pingpong";
  readonly depth?: number;
  readonly parallax?: number | { readonly x: number; readonly y: number };
}

export interface VisualTrack extends TrackProps {
  readonly kind?: "visual" | "video";
  readonly clips: readonly VisualClip[];
}

export interface AudioTrack extends TrackProps {
  readonly kind: "audio";
  readonly clips: readonly (AudioClip | SoundClip | TtsClip)[];
}

export type SubtitleTrackKind = "subtitle";

export interface SubtitleTrack extends TrackProps {
  readonly kind: SubtitleTrackKind;
  readonly clips: readonly SubtitleClip[];
}

export interface FolderTrack extends TrackProps {
  readonly kind: "folder";
  readonly clips: readonly VisualClip[];
}

export type AnyTrack = VisualTrack | AudioTrack | SubtitleTrack | FolderTrack;

export interface TimelineClipSource {
  readonly [key: string]: unknown;
}

export interface Timeline {
  readonly name?: string;
  readonly tracks: readonly AnyTrack[];
  readonly offset?: number | string;
  readonly speed?: number;
  readonly duration?: number | string;
}

export type TimelineClip = VisualClip | AudioClip | SoundClip | TtsClip;

export function trackKindOf(track: AnyTrack): TrackKind {
  return (track.kind ?? "visual") as TrackKind;
}

export function isVisualTrack(track: AnyTrack): track is VisualTrack {
  const kind = trackKindOf(track);
  return kind === "visual" || kind === "video";
}

export function isFolderTrack(track: AnyTrack): track is FolderTrack {
  return trackKindOf(track) === "folder";
}

export function isAudioTrack(track: AnyTrack): track is AudioTrack {
  return trackKindOf(track) === "audio";
}

export function isSubtitleTrack(track: AnyTrack): track is SubtitleTrack {
  return trackKindOf(track) === "subtitle";
}

export function allClips(timeline: Timeline): readonly TimelineClip[] {
  return timeline.tracks.flatMap((track) => track.clips as readonly TimelineClip[]);
}
