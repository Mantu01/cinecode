import type {
  AudioClip,
  Clip,
  EffectRef,
  SoundClip,
  SubtitleClip,
  TransitionRef,
  VisualClip,
} from "../types/clips.js";
import type { AudioTrack, AnyTrack, FolderTrack, Timeline, TrackMatteSpec, VisualTrack, SubtitleTrack, FolderCompositingMode } from "../types/tracks.js";
import { brandDefinition } from "../../manifest/brands.js";
import type { Composition, CompositionProps } from "../types/composition.js";
import type { BlendMode } from "../types/visual.js";
import { type FrameConversion, createConversion, timeInputToFrames } from "../time/convert.js";
import { computeClipSpan } from "../validation/timeline.js";
import { parseDurationInput, parseTimeInput } from "../time-input.js";
import { createError, ErrorCode } from "../../errors/index.js";
import {
  gradientMeshClip,
  meshWarpClip,
  text3dClip,
} from "./builder-clips.js";
import { assertKnownKeys } from "./validate.js";

export { gradientMeshClip, meshWarpClip, text3dClip };

const TRACK_OPTION_KEYS: readonly string[] = [
  "id", "parentTrackId", "compositing", "blendMode", "muted", "visible", "solo", "locked", "opacity", "blend", "trackMatte", "kind", "timeStep", "holdFrames", "timeScale", "loop", "depth", "parallax",
];
const AUDIO_TRACK_OPTION_KEYS: readonly string[] = [
  "id", "parentTrackId", "muted", "visible", "solo", "locked", "volume", "busId",
];
const SUBTITLE_TRACK_OPTION_KEYS: readonly string[] = ["id", "parentTrackId", "muted", "visible", "solo", "locked"];
const FOLDER_TRACK_OPTION_KEYS: readonly string[] = [
  "id", "parentTrackId", "compositing", "blendMode", "muted", "visible", "solo", "locked", "opacity", "blend", "trackMatte", "busId", "depth", "parallax",
];
const SEQUENCE_OPTION_KEYS: readonly string[] = ["trackName", "start", "muted", "opacity", "blend"];
const TIMELINE_OPTION_KEYS: readonly string[] = ["name", "speed", "offset", "duration"];

export interface VisualTrackOptions {
  readonly id?: string; readonly parentTrackId?: string; readonly compositing?: FolderCompositingMode;
  readonly blendMode?: BlendMode; readonly muted?: boolean; readonly visible?: boolean;
  readonly solo?: boolean; readonly locked?: boolean; readonly opacity?: number;
  readonly blend?: BlendMode; readonly trackMatte?: TrackMatteSpec; readonly kind?: "visual" | "video";
  readonly timeStep?: number; readonly holdFrames?: number; readonly timeScale?: number; readonly loop?: boolean | "pingpong";
  readonly depth?: number; readonly parallax?: number | { readonly x: number; readonly y: number };
}

export function track(
  name: string,
  clips: readonly VisualClip[],
  options: VisualTrackOptions = {},
): VisualTrack {
  assertKnownKeys(options as Record<string, unknown>, TRACK_OPTION_KEYS, "track");
  if (options.muted !== undefined && typeof options.muted !== "boolean") {
    throw createError(ErrorCode.CC1012, { reason: `Track muted must be a boolean, got ${typeof options.muted}` });
  }
  if (options.opacity !== undefined) {
    if (typeof options.opacity !== "number" || !Number.isFinite(options.opacity) || options.opacity < 0 || options.opacity > 1) {
      throw createError(ErrorCode.CC1012, { reason: `Track opacity must be a number between 0 and 1, got ${options.opacity}` });
    }
  }
  const normalized = Array.isArray(clips)
    ? clips.filter((clip): clip is VisualClip => !!clip && typeof clip === "object" && (clip as Record<string, unknown>).type !== undefined)
    : [];
  const sorted = [...normalized]
    .map((c, idx) => ({ c, idx }))
    .sort((a, b) => {
      const startA = parseStartSeconds(a.c.start);
      const startB = parseStartSeconds(b.c.start);
      return startA - startB || a.idx - b.idx;
    })
    .map((item) => item.c);
  return {
    ...options,
    name,
    kind: options.kind ?? "visual",
    clips: sorted as readonly VisualClip[],
  };
}

export function folderTrack(
  idOrName: string,
  options: Omit<VisualTrackOptions, "kind"> & { readonly name?: string; readonly busId?: string } = {},
): FolderTrack {
  assertKnownKeys(options as Record<string, unknown>, FOLDER_TRACK_OPTION_KEYS, "folderTrack");
  return {
    id: options.id ?? idOrName,
    name: options.name ?? idOrName,
    kind: "folder",
    clips: [],
    ...options,
  };
}

export function audioTrack(
  name: string,
  clips: readonly (AudioClip | SoundClip)[],
  options: {
    readonly id?: string;
    readonly parentTrackId?: string;
    readonly muted?: boolean;
    readonly visible?: boolean;
    readonly solo?: boolean;
    readonly locked?: boolean;
    readonly volume?: number;
    readonly busId?: string;
  } = {},
): AudioTrack {
  assertKnownKeys(options as Record<string, unknown>, AUDIO_TRACK_OPTION_KEYS, "audioTrack");
  return { name, kind: "audio", clips, ...options };
}

export function subtitleTrack(
  name: string,
  clips: readonly SubtitleClip[],
  options: {
    readonly id?: string;
    readonly parentTrackId?: string;
    readonly muted?: boolean;
    readonly visible?: boolean;
    readonly solo?: boolean;
    readonly locked?: boolean;
  } = {},
): SubtitleTrack {
  assertKnownKeys(options as Record<string, unknown>, SUBTITLE_TRACK_OPTION_KEYS, "subtitleTrack");
  return { name, kind: "subtitle", clips, ...options };
}

export interface SequenceOptions {
  readonly trackName?: string;
  readonly start?: number | string;
  readonly muted?: boolean;
  readonly opacity?: number;
  readonly blend?: BlendMode;
}

export function sequence(clips: readonly VisualClip[], options: SequenceOptions = {}): VisualTrack {
  assertKnownKeys(options as Record<string, unknown>, SEQUENCE_OPTION_KEYS, "sequence");
  let startSeconds = 0;
  if (options.start !== undefined) {
    if (typeof options.start === "number") {
      if (!Number.isFinite(options.start) || options.start < 0) {
        throw createError(ErrorCode.CC1012, { reason: `Sequence start must be non-negative, got ${options.start}` });
      }
      startSeconds = options.start;
    } else if (typeof options.start === "string") {
      const parsed = parseTimeInput(options.start, 30);
      if (!parsed.ok || parsed.time.seconds < 0) {
        throw createError(ErrorCode.CC1012, { reason: `Sequence start must be non-negative, got "${options.start}"` });
      }
      startSeconds = parsed.time.seconds;
    } else {
      throw createError(ErrorCode.CC1012, { reason: `Sequence start must be a number or string, got ${typeof options.start}` });
    }
  }
  if (options.muted !== undefined && typeof options.muted !== "boolean") {
    throw createError(ErrorCode.CC1012, { reason: `Sequence muted must be a boolean, got ${typeof options.muted}` });
  }
  if (options.opacity !== undefined) {
    if (typeof options.opacity !== "number" || !Number.isFinite(options.opacity) || options.opacity < 0 || options.opacity > 1) {
      throw createError(ErrorCode.CC1012, { reason: `Sequence opacity must be a number between 0 and 1, got ${options.opacity}` });
    }
  }

  let cursorSeconds = startSeconds;
  const placed: VisualClip[] = [];
  for (let i = 0; i < clips.length; i += 1) {
    const clip = clips[i]!;
    if (i === 0) {
      // The first clip starts at sequence start; transitionIn does not produce negative start
      placed.push({ ...clip, start: cursorSeconds });
      cursorSeconds += restOf(clip);
    } else {
      const overlap = transitionDuration(clip.transitionIn);
      const clipStart = Math.max(startSeconds, cursorSeconds - overlap);
      placed.push({ ...clip, start: clipStart });
      cursorSeconds = clipStart + restOf(clip);
    }
  }
  return {
    name: options.trackName ?? "sequence",
    kind: "visual",
    clips: placed,
    muted: options.muted,
    opacity: options.opacity,
    blend: options.blend,
  };
}

const DEFAULT_TRANSITION_SECONDS = 0.5;

function parseStartSeconds(value: number | string | undefined): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string") {
    const parsed = parseTimeInput(value, 30);
    if (parsed.ok) return parsed.time.seconds;
  }
  return 0;
}

function transitionDuration(transitionIn: TransitionRef | undefined): number {
  if (transitionIn === undefined) return 0;
  if (typeof transitionIn.duration === "string") {
    const parsed = parseDurationInput(transitionIn.duration, 30);
    return parsed.ok ? parsed.seconds : DEFAULT_TRANSITION_SECONDS;
  }
  if (typeof transitionIn.duration === "number") return transitionIn.duration;
  return DEFAULT_TRANSITION_SECONDS;
}

function restOf(clip: VisualClip): number {
  if (typeof clip.duration === "number") return clip.duration;
  if (typeof clip.duration === "string") {
    const parsed = parseDurationInput(clip.duration, 30);
    if (parsed.ok && parsed.seconds > 0) return parsed.seconds;
  }
  const s = parseStartSeconds(clip.start);
  if (clip.end !== undefined) {
    const e = parseStartSeconds(clip.end);
    return Math.max(0, e - s);
  }
  return 1;
}

export interface TimelineOptions {
  name?: string;
  speed?: number;
  offset?: number | string;
  duration?: number | string;
}

export function timeline(...inputs: Array<readonly AnyTrack[] | AnyTrack | Timeline | TimelineOptions>): Timeline {
  const tracks: AnyTrack[] = [];
  let name: string | undefined;
  let speed: number | undefined;
  let offset: number | string | undefined;
  let duration: number | string | undefined;

  for (const input of inputs) {
    if (!input) continue;
    if (Array.isArray(input)) {
      for (const t of input) {
        if (t && typeof t === "object") tracks.push(t as AnyTrack);
      }
      continue;
    }
    if (typeof input === "object") {
      // Check if it's a Timeline with tracks
      if ("tracks" in input && Array.isArray((input as Timeline).tracks)) {
        const t = input as Timeline;
        tracks.push(...t.tracks);
        if (t.name !== undefined && name === undefined) name = t.name;
        if (t.speed !== undefined && speed === undefined) speed = t.speed;
        if (t.offset !== undefined && offset === undefined) offset = t.offset;
        if (t.duration !== undefined && duration === undefined) duration = t.duration;
        continue;
      }
      // Check if it's a single track with clips
      if ("clips" in input && Array.isArray((input as AnyTrack).clips)) {
        tracks.push(input as AnyTrack);
        continue;
      }
      // Otherwise it's TimelineOptions
      assertKnownKeys(input as Record<string, unknown>, TIMELINE_OPTION_KEYS, "timeline");
      const opts = input as TimelineOptions;
      if (opts.speed !== undefined) {
        if (typeof opts.speed !== "number" || !Number.isFinite(opts.speed) || opts.speed <= 0) {
          throw createError(ErrorCode.CC1012, { reason: `Timeline speed must be a positive number, got ${opts.speed}` });
        }
        speed = opts.speed;
      }
      if (opts.offset !== undefined) {
        if (typeof opts.offset === "number" && (opts.offset < 0 || !Number.isFinite(opts.offset))) {
          throw createError(ErrorCode.CC1012, { reason: `Timeline offset must be non-negative, got ${opts.offset}` });
        }
        offset = opts.offset;
      }
      if (opts.duration !== undefined) {
        if (typeof opts.duration === "number" && (opts.duration <= 0 || !Number.isFinite(opts.duration))) {
          throw createError(ErrorCode.CC1012, { reason: `Timeline duration must be positive, got ${opts.duration}` });
        }
        duration = opts.duration;
      }
      if (opts.name !== undefined) name = opts.name;
    }
  }

  return {
    tracks,
    ...(name !== undefined ? { name } : {}),
    ...(speed !== undefined ? { speed } : {}),
    ...(offset !== undefined ? { offset } : {}),
    ...(duration !== undefined ? { duration } : {}),
  };
}

export function composition(props: CompositionProps): Composition {
  return brandDefinition(
    { ...props, background: props.background ?? "#000000", audio: props.audio ?? { sampleRate: 48000, channels: 2, masterVolume: 1 } },
    "composition",
  );
}

export function compositionDuration(composition: Composition, conversion: FrameConversion): number {
  if (composition.duration !== undefined) {
    return timeInputToFrames(composition.duration, conversion);
  }
  return rootSpanFrames(composition.rootTimeline, conversion);
}

function rootSpanFrames(root: Timeline, conversion: FrameConversion): number {
  let max = 0;
  for (const track of root.tracks) {
    for (const clip of track.clips) {
      const span = computeClipSpan(clip as Clip, conversion);
      max = Math.max(max, span.endFrames);
    }
  }
  return max === 0 ? 1 : max;
}

export function createCompositionConversion(composition: Composition): FrameConversion {
  return createConversion(composition.fps);
}

export function clipAt(clip: VisualClip, conversion: FrameConversion): { start: number; end: number } {
  const span = computeClipSpan(clip, conversion);
  return { start: span.startFrames, end: span.endFrames };
}

export { type EffectRef };
