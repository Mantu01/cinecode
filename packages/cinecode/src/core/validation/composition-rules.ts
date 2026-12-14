import type { Clip, Composition } from "../types/index.js";
import type { ComponentRegistry } from "../define/component-registry.js";
import { createConversion } from "../time/index.js";
import { timeInputToFrames } from "../time/convert.js";
import { findTimelineOvershoots } from "../time/timeline.js";
import { createError, ErrorCode, type CinecodeError } from "../../errors/index.js";
import { AUTHORING_CODES, authoringIssue, type ValidationIssue } from "./errors.js";

export interface CompositionValidation {
  readonly composition: string;
  readonly valid: boolean;
  readonly errors: readonly ValidationIssue[];
  readonly warnings: readonly ValidationIssue[];
  readonly checkedClips: number;
}

export interface CompositionValidationOptions {
  readonly effects?: readonly string[];
  readonly transitions?: readonly string[];
  readonly componentRegistry?: ComponentRegistry;
}

export function isInvalidTime(value: unknown): boolean {
  if (value === undefined) return false;
  if (typeof value === "number") return !Number.isFinite(value);
  if (typeof value === "string") return value.trim() === "" || Number.isNaN(parseFloat(value));
  return true;
}

export function timecode(frame: number, fps: number): string {
  const total = Math.max(0, frame) / fps;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = Math.floor(total % 60);
  const frames = Math.round((total % 1) * fps);
  return [hours, minutes, seconds, frames].map((part) => String(part).padStart(2, "0")).join(":");
}

export function issueAt(
  issue: ValidationIssue,
  name: string,
  track: string | undefined,
  frame: number,
  fps: number,
): ValidationIssue {
  return { ...issue, clipName: name, trackName: track, timecode: timecode(frame, fps) };
}

export function clipNameOf(clip: Clip): string {
  const named = clip as { name?: string };
  return named.name ?? clip.type;
}

function timeInputToFramesSafe(value: number | string, conversion: ReturnType<typeof createConversion>): number | undefined {
  try {
    const frames = timeInputToFrames(value, conversion);
    return Number.isFinite(frames) ? frames : undefined;
  } catch { // Note: handled: optional value absent; caller handles the fallback
    return undefined;
  }
}

export function validateCompositionBoundary(
  composition: Composition,
  conversion: ReturnType<typeof createConversion>,
  errors: ValidationIssue[],
  warnings: ValidationIssue[],
): void {
  if (composition.duration === undefined) return;
  const durationFrames = timeInputToFramesSafe(composition.duration, conversion);
  if (durationFrames === undefined) return;
  const behavior = composition.boundaryBehavior ?? "clamp";
  if (behavior === "extend") return;
  for (const overshoot of findTimelineOvershoots(composition.rootTimeline, conversion, durationFrames)) {
    const issue = authoringIssue(
      AUTHORING_CODES.timelineOvershoot,
      `Clip "${overshoot.clipName}" overshoots the composition boundary by ${overshoot.overshootFrames} frame(s)`,
      {
        clipName: overshoot.clipName,
        trackName: overshoot.trackName,
        timecode: timecode(durationFrames, composition.fps),
        hint: behavior === "strict" ? "Trim the clip or raise composition.duration" : "The clip will be clamped to the composition duration",
      },
    );
    (behavior === "strict" ? errors : warnings).push(
      behavior === "strict" ? issue : { ...issue, severity: "warning" },
    );
  }
}

export function validateSplitScreenLayout(composition: Composition, errors: ValidationIssue[]): void {
  const config = composition.splitScreen;
  if (!config) return;
  const tracks = composition.rootTimeline.tracks;
  const visualTracks = tracks.filter((track) => track.kind !== "audio" && track.kind !== "subtitle").length;
  const regions = config.regions ?? [];
  for (let regionIndex = 0; regionIndex < regions.length; regionIndex++) {
    const region = regions[regionIndex]!;
    const source = region.track ?? (Number.isInteger(region.clipIndex) ? `track ${region.clipIndex}` : "no source");
    if (
      !Number.isFinite(region.x) ||
      !Number.isFinite(region.y) ||
      !Number.isFinite(region.width) ||
      !Number.isFinite(region.height) ||
      region.width <= 0 ||
      region.height <= 0 ||
      region.x < 0 ||
      region.y < 0 ||
      region.x + region.width > 1.000001 ||
      region.y + region.height > 1.000001
    ) {
      errors.push(
        authoringIssue(AUTHORING_CODES.invalidComposition, `Split-screen region ${regionIndex} (${source}) has an invalid rectangle`, {
          hint: "Region rectangles must be non-zero, finite and inside the composition bounds.",
        }),
      );
    }
    if (region.track !== undefined) {
      const track = tracks.find((entry) => entry.name === region.track);
      if (!track || track.kind === "audio" || track.kind === "subtitle") {
        errors.push(
          authoringIssue(AUTHORING_CODES.invalidComposition, `Split-screen region ${regionIndex} references missing track "${region.track}"`, {
            hint: "Use the name of a visual track declared in the composition.",
          }),
        );
      }
    } else if (!Number.isInteger(region.clipIndex) || region.clipIndex < 0 || region.clipIndex >= visualTracks) {
      errors.push(
        authoringIssue(AUTHORING_CODES.invalidComposition, `Split-screen region ${regionIndex} references missing track index ${region.clipIndex}`, {
          hint: `Regions may reference track indexes 0-${Math.max(0, visualTracks - 1)}; found ${visualTracks} visual track(s).`,
        }),
      );
    }
  }
  for (let i = 0; i < regions.length; i += 1) {
    for (let j = i + 1; j < regions.length; j += 1) {
      const a = regions[i]!;
      const b = regions[j]!;
      const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
      if (overlapX > 0 && overlapY > 0) {
        errors.push(
          authoringIssue(AUTHORING_CODES.invalidComposition, `Split-screen regions ${i} and ${j} overlap`, {
            hint: "Region rectangles must not overlap.",
          }),
        );
      }
    }
  }
}

/** Converts fatal validation issues into one coded error that names the first offender. */
export function compositionValidationError(
  result: CompositionValidation,
  file?: string,
): CinecodeError {
  const first = result.errors[0]!;
  const isSingleExt = result.errors.length === 1 && first.code === ErrorCode.CC3007 && /unknown (?:effect|transition)/i.test(first.message);
  const error = createError(
    isSingleExt ? ErrorCode.CC3007 : ErrorCode.CC1013,
    isSingleExt ? { kind: "extension", id: first.clipName ?? "clip", available: first.hint ?? "" } : { count: result.errors.length },
    {
      location: { file, clip: first.clipName, track: first.trackName, time: first.timecode },
      fixHint: first.hint,
    },
  );
  error.message = `${error.message}: [${first.code}] ${first.message}${isSingleExt && first.hint ? ` (${first.hint})` : ""}`;
  (error as CinecodeError & { issues?: readonly ValidationIssue[] }).issues = result.errors;
  return error;
}
