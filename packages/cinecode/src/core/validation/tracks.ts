import type { AnyTrack, Composition } from "../types/index.js";
import { type FrameConversion, timeInputToFrames } from "../time/convert.js";
import { AUTHORING_CODES, authoringIssue, type ValidationIssue } from "./errors.js";
import { detectDirectedCycle, validateTimelineRigAndTiming } from "./tracks-rig.js";

const VALID_MATTE_MODES = new Set(["alpha", "alpha-inverted", "luma", "luma-inverted"]);
const VALID_COMPOSITING_MODES = new Set(["passthrough", "isolated"]);

export function trackIdentifier(track: AnyTrack): string | undefined {
  return track.id ?? track.name;
}

function trackLabel(track: AnyTrack, index: number): string {
  return track.id ?? track.name ?? `track[${index}]`;
}

function resolveTrackIndex(tracks: readonly AnyTrack[], targetId: string): number {
  const byExplicitId = tracks.findIndex((t) => t.id === targetId);
  if (byExplicitId >= 0) return byExplicitId;
  return tracks.findIndex((t) => t.name === targetId);
}

/** Validates folder hierarchy, track mattes, workArea, markers, and audio bus cycles. */
export function validateTrackFeatures(
  composition: Composition,
  conversion: FrameConversion,
  errors: ValidationIssue[],
): void {
  const tracks = composition.rootTimeline.tracks;
  const seenIds = new Map<string, number>();

  for (let i = 0; i < tracks.length; i++) {
    const track = tracks[i]!;
    const label = trackLabel(track, i);
    if (track.id !== undefined) {
      const prev = seenIds.get(track.id);
      if (prev !== undefined) {
        errors.push(
          authoringIssue(
            AUTHORING_CODES.invalidComposition,
            `Duplicate track id "${track.id}" (tracks ${prev} and ${i})`,
            { trackName: track.name ?? track.id },
          ),
        );
      } else {
        seenIds.set(track.id, i);
      }
    }
    if (track.compositing !== undefined && !VALID_COMPOSITING_MODES.has(track.compositing)) {
      errors.push(
        authoringIssue(
          AUTHORING_CODES.invalidComposition,
          `Track "${label}" has invalid compositing mode "${String(track.compositing)}"`,
          { trackName: track.name ?? track.id, hint: 'Use "passthrough" or "isolated".' },
        ),
      );
    }
    if (track.parentTrackId !== undefined) {
      const parentIdx = resolveTrackIndex(tracks, track.parentTrackId);
      if (parentIdx < 0) {
        errors.push(
          authoringIssue(
            AUTHORING_CODES.invalidComposition,
            `Track "${label}" references missing parentTrackId "${track.parentTrackId}"`,
            { trackName: track.name ?? track.id },
          ),
        );
      } else if (tracks[parentIdx]!.kind !== "folder") {
        errors.push(
          authoringIssue(
            AUTHORING_CODES.invalidComposition,
            `Track "${label}" parentTrackId "${track.parentTrackId}" must reference a track with kind "folder"`,
            { trackName: track.name ?? track.id },
          ),
        );
      }
    }
    if (track.trackMatte !== undefined) {
      const { trackId, mode } = track.trackMatte;
      if (!VALID_MATTE_MODES.has(mode)) {
        errors.push(
          authoringIssue(
            AUTHORING_CODES.invalidComposition,
            `Track "${label}" has invalid trackMatte mode "${String(mode)}"`,
            { trackName: track.name ?? track.id, hint: 'Use "alpha", "alpha-inverted", "luma", or "luma-inverted".' },
          ),
        );
      }
      if (resolveTrackIndex(tracks, trackId) < 0) {
        errors.push(
          authoringIssue(
            AUTHORING_CODES.invalidComposition,
            `Track "${label}" trackMatte references missing track "${trackId}"`,
            { trackName: track.name ?? track.id },
          ),
        );
      }
    }
  }

  const parentEdge = (i: number): readonly number[] => {
    const pid = tracks[i]!.parentTrackId;
    if (pid === undefined) return [];
    const target = resolveTrackIndex(tracks, pid);
    return target >= 0 ? [target] : [];
  };
  const folderCycleIdx = detectDirectedCycle(tracks.length, parentEdge);
  if (folderCycleIdx !== null) {
    const label = trackLabel(tracks[folderCycleIdx]!, folderCycleIdx);
    errors.push(
      authoringIssue(AUTHORING_CODES.invalidComposition, `Cyclic parentTrackId hierarchy detected at track "${label}"`, {
        trackName: label,
      }),
    );
  }

  const childrenOf: number[][] = Array.from({ length: tracks.length }, () => []);
  for (let i = 0; i < tracks.length; i++) {
    const pid = tracks[i]!.parentTrackId;
    if (pid !== undefined) {
      const parentIdx = resolveTrackIndex(tracks, pid);
      if (parentIdx >= 0 && parentIdx !== i) childrenOf[parentIdx]!.push(i);
    }
  }
  const matteCycleIdx = detectDirectedCycle(tracks.length, (i) => {
    const deps = [...childrenOf[i]!];
    const matte = tracks[i]!.trackMatte;
    if (matte !== undefined) {
      const target = resolveTrackIndex(tracks, matte.trackId);
      if (target >= 0) deps.push(target);
    }
    return deps;
  });
  if (matteCycleIdx !== null) {
    const label = trackLabel(tracks[matteCycleIdx]!, matteCycleIdx);
    errors.push(
      authoringIssue(AUTHORING_CODES.invalidComposition, `Cyclic trackMatte dependency detected at track "${label}"`, {
        trackName: label,
      }),
    );
  }

  if (composition.workArea !== undefined) {
    const { inFrame, outFrame } = composition.workArea;
    if (!Number.isFinite(inFrame) || !Number.isFinite(outFrame) || inFrame < 0 || outFrame < inFrame) {
      errors.push(
        authoringIssue(
          AUTHORING_CODES.invalidComposition,
          `Composition "${composition.name}" has invalid workArea [${inFrame}, ${outFrame}]`,
          { hint: "Require finite workArea with 0 <= inFrame <= outFrame." },
        ),
      );
    }
  }

  if (composition.markers !== undefined) {
    for (let i = 0; i < composition.markers.length; i++) {
      const marker = composition.markers[i]!;
      if (typeof marker.label !== "string" || marker.label.trim().length === 0) {
        errors.push(
          authoringIssue(AUTHORING_CODES.invalidComposition, `Marker[${i}] must have a non-empty label`),
        );
      }
      try {
        const frame = marker.frame !== undefined
          ? marker.frame
          : marker.time !== undefined
            ? timeInputToFrames(marker.time, conversion)
            : -1;
        if (!Number.isFinite(frame) || frame < 0) {
          errors.push(
            authoringIssue(AUTHORING_CODES.invalidComposition, `Marker "${marker.label}" has negative or invalid time/frame`),
          );
        }
      } catch { // Note: handled: convert invalid marker time input to CC3007 validation error
        errors.push(
          authoringIssue(AUTHORING_CODES.invalidComposition, `Marker "${marker.label}" has unparseable time "${String(marker.time)}"`),
        );
      }
    }
  }

  const buses = composition.audio?.buses;
  if (buses && buses.length > 0) {
    const busIndex = new Map<string, number>();
    for (let i = 0; i < buses.length; i++) {
      const bus = buses[i]!;
      if (busIndex.has(bus.id)) {
        errors.push(
          authoringIssue(AUTHORING_CODES.invalidComposition, `Duplicate audio bus id "${bus.id}"`),
        );
      } else {
        busIndex.set(bus.id, i);
      }
    }
    for (const bus of buses) {
      if (bus.parentBusId !== undefined && bus.parentBusId !== "master" && !busIndex.has(bus.parentBusId)) {
        errors.push(
          authoringIssue(
            AUTHORING_CODES.invalidComposition,
            `Audio bus "${bus.id}" references missing parentBusId "${bus.parentBusId}"`,
          ),
        );
      }
    }
    const busCycle = detectDirectedCycle(buses.length, (i) => {
      const pid = buses[i]!.parentBusId;
      if (pid === undefined || pid === "master") return [];
      const target = busIndex.get(pid);
      return target !== undefined ? [target] : [];
    });
    if (busCycle !== null) {
      errors.push(
        authoringIssue(AUTHORING_CODES.invalidComposition, `Cyclic audio bus routing detected at "${buses[busCycle]!.id}"`),
      );
    }
  }

  validateTimelineRigAndTiming(composition.rootTimeline, "rootTimeline", errors);
  if (composition.scenes) {
    for (const [sceneName, sceneTimeline] of Object.entries(composition.scenes)) {
      validateTimelineRigAndTiming(sceneTimeline, `scene "${sceneName}"`, errors);
    }
  }
}
