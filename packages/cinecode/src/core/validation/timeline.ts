import type { Timeline } from "../types/tracks.js";
import type { Clip } from "../types/clips.js";
import { clipName } from "../types/clips.js";
import type { FrameConversion } from "../time/convert.js";
import { timeInputToFrames } from "../time/convert.js";
import { AUTHORING_CODES, type ValidationIssue, authoringIssue } from "./errors.js";
import { validateSubtitleClipIssue } from "./timeline-subtitle.js";
import { findTimelineOvershoots } from "../time/timeline.js";

export { normalizeSource, scanSourceForNonDeterminism } from "./determinism-scan.js";

export const CLIP_TYPES = new Set([
  "video",
  "image",
  "text",
  "shape",
  "solid",
  "group",
  "scene",
  "component",
  "audio",
  "sound",
  "tts",
  "model3d",
  "svg",
  "particle",
  "noise",
  "audioVisualizer",
  "chromakey",
  "subtitle",
  "dataViz",
  "sticker",
  "gradient-mesh",
  "meshwarp",
  "text3d",
  "multiCamera",
  "adjustment",
  "canvas",
  "cel",
  "camera2d",
]);

export interface ClipSpan {
  readonly clip: Clip;
  readonly startFrames: number;
  readonly rawStartFrames?: number;
  readonly endFrames: number;
  readonly declared: boolean;
}

export function computeClipSpan(clip: Clip, conversion: FrameConversion): ClipSpan {
  const rawStart = clip.start === undefined ? 0 : timeInputToFrames(clip.start, conversion);
  const startFrames = Math.max(0, rawStart);
  let endFrames: number;
  if (clip.duration !== undefined) {
    endFrames = startFrames + timeInputToFrames(clip.duration, conversion);
  } else if (clip.end !== undefined) {
    endFrames = timeInputToFrames(clip.end, conversion);
  } else {
    endFrames = startFrames + 1;
  }
  const declared = endFrames <= startFrames;
  if (declared) {
    endFrames = startFrames + 1;
  }
  return { clip, startFrames, rawStartFrames: rawStart, endFrames, declared };
}

export function minimumDurationFrames(_conversion: FrameConversion): number {
  return 1;
}

export interface TimelineValidationContext {
  readonly conversion: FrameConversion;
  readonly compositionWidth?: number;
  readonly compositionHeight?: number;
  readonly durationFrames?: number;
  readonly boundaryBehavior?: "clamp" | "extend" | "strict";
}

export function validateTimeline(
  timeline: Timeline,
  context: TimelineValidationContext,
  position?: { file: string; line: number; column: number },
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  for (const track of timeline.tracks) {
    for (const clip of track.clips) {
      if ((clip as Clip).type !== "subtitle" && track.kind !== "subtitle") continue;
      const issue = validateSubtitleClipIssue(clip as Clip, track.name, position);
      if (issue) issues.push(issue);
    }
    const spans = track.clips
      .map((clip, index) => ({ span: computeClipSpan(clip as Clip, context.conversion), index }))
      .sort((a, b) => a.span.startFrames - b.span.startFrames || a.index - b.index)
      .map((item) => item.span);

    for (const span of spans) {
      if (span.declared) {
        const name = clipName(span.clip);
        issues.push(
          authoringIssue(AUTHORING_CODES.invalidDuration, `Clip "${name}" has zero or negative duration`, {
            clipName: name,
            trackName: track.name,
            position,
          }),
        );
        continue;
      }
      if ((span.rawStartFrames ?? span.startFrames) < 0) {
        const name = clipName(span.clip);
        issues.push(
          authoringIssue(AUTHORING_CODES.outsideComposition, `Clip "${name}" starts before the composition start`, {
            clipName: name,
            trackName: track.name,
            position,
          }),
        );
      }
    }

    if (track.kind !== "audio" && track.kind !== "folder") {
      for (let i = 1; i < spans.length; i += 1) {
        const previous = spans[i - 1]!;
        const current = spans[i]!;
        if (current.startFrames < previous.endFrames) {
          const hasDeclaredTransition =
            hasTransition(previous.clip, "transitionOut") && hasTransition(current.clip, "transitionIn");
          if (!hasDeclaredTransition) {
            const name = clipName(current.clip);
            issues.push(
              authoringIssue(
                AUTHORING_CODES.overlappingClips,
                `Clip "${name}" overlaps the previous clip on track "${track.name ?? "unnamed"}"`,
                { clipName: name, trackName: track.name, position },
              ),
            );
          }
        }
      }
    }
  }

  if (context.durationFrames !== undefined) {
    const behavior = context.boundaryBehavior ?? "clamp";
    if (behavior !== "extend") {
      for (const overshoot of findTimelineOvershoots(timeline, context.conversion, context.durationFrames)) {
        const message = `Clip "${overshoot.clipName}" overshoots the composition boundary by ${overshoot.overshootFrames} frame(s)`;
        const issue = authoringIssue(AUTHORING_CODES.timelineOvershoot, message, {
          clipName: overshoot.clipName,
          trackName: overshoot.trackName,
          position,
          hint: behavior === "strict" ? "Trim the clip or raise composition.duration" : "The clip will be clamped to the composition duration",
        });
        issues.push({ ...issue, severity: behavior === "strict" ? "error" : "warning" });
      }
    }
  }

  return issues;
}

function hasTransition(clip: Clip, key: "transitionIn" | "transitionOut"): boolean {
  const value: unknown = (clip as unknown as Record<string, unknown>)[key];
  return value !== undefined && value !== null;
}
