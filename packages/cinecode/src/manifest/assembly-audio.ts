import type {
  AnyTrack,
  AudioClip,
  AudioPlacement,
  Composition,
} from "../core/types/index.js";
import {
  audioTrack as makeAudioTrack,
  composition as makeComposition,
  timeline as makeTimeline,
} from "../core/clips/builders.js";
import { createError, ErrorCode } from "../errors/index.js";
import { resolveMediaFilePath } from "../media/paths.js";
import { resolveCompositionGeometry } from "./target.js";
import { resolveAudioBuffer } from "./audio-resolve.js";
import { toSeconds, findEntry, type ManifestProject } from "./index.js";

/** Assembles a standalone audio asset manifest entry into an audio-only Composition. */
export async function composeAudioComposition(
  project: ManifestProject,
  audioId: string,
): Promise<Composition> {
  const { config, manifest } = project;
  const entry = findEntry(manifest.audio, audioId, "audio");
  const fps = config.video?.fps ?? 30;
  const duration = toSeconds(entry.duration, fps) ?? 1;
  const audio = await assembleAudioTracks(project, [entry.id], duration);
  const geometry = resolveCompositionGeometry({
    entry,
    config,
    contentDuration: duration,
    manifestPath: project.entryPath,
    kind: "audio",
  });
  const sampleRate = (entry.sampleRate ?? config.audio?.sampleRate ?? 48000) as 22050 | 44100 | 48000 | 96000;
  return makeComposition({
    name: entry.id,
    width: 0,
    height: 0,
    fps: geometry.fps,
    background: "#000000",
    duration: geometry.duration,
    contentDuration: duration,
    audioPlacements: audio.placements,
    audio: {
      sampleRate,
      channels: (entry.channels as 1 | 2) ?? config.audio?.channels ?? 2,
      masterVolume: entry.gain ?? config.audio?.masterVolume ?? 1,
    },
    rootTimeline: makeTimeline(audio.tracks, { name: entry.id, duration: geometry.duration }),
  });
}

/** Resolves and mixes all referenced audio entries for a timeline. */
export async function assembleAudioTracks(
  project: ManifestProject,
  audioRef: readonly string[] | undefined,
  duration: number,
): Promise<{ tracks: AnyTrack[]; placements: AudioPlacement[] }> {
  if (!audioRef || audioRef.length === 0) return { tracks: [], placements: [] };
  const { manifest } = project;
  const clips: AudioClip[] = [];
  const placements: AudioPlacement[] = [];

  for (const audioId of audioRef) {
    const entry = findEntry(manifest.audio, audioId, "audio");
    const gain = entry.gain ?? 1;
    if (typeof gain !== "number" || !Number.isFinite(gain) || gain < 0 || gain > 4) {
      throw createError(ErrorCode.CC1012, { reason: `Audio entry "${audioId}" gain must be between 0 and 4, got ${gain}` });
    }
    placements.push({ id: audioId, start: 0, duration, gain });
    if (entry.src && !entry.file) {
      clips.push({ type: "audio", src: resolveMediaFilePath(entry.src, project.rootDir, project.config), start: 0, duration, volume: gain });
      continue;
    }
    const buffer = await resolveAudioBuffer(project, audioId);
    clips.push({ type: "audio", src: "", buffer, start: 0, duration, volume: gain });
  }

  return {
    tracks: clips.length > 0 ? [makeAudioTrack("timeline-audio", clips)] : [],
    placements,
  };
}
