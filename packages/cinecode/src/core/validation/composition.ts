import type { Clip, ComponentClip, Composition, VisualClip } from "../types/index.js";
import { createConversion } from "../time/index.js";
import { expandComponentClip } from "../define/component-expand.js";
import { listEffects, listTransitions } from "../../extensions/index.js";
import { AUTHORING_CODES, authoringIssue, type ValidationIssue } from "./errors.js";
import { CLIP_TYPES, computeClipSpan } from "./timeline.js";
import {
  clipNameOf,
  compositionValidationError,
  isInvalidTime,
  issueAt,
  validateCompositionBoundary,
  validateSplitScreenLayout,
  type CompositionValidation,
  type CompositionValidationOptions,
} from "./composition-rules.js";
import { validateTrackFeatures } from "./tracks.js";

export { CLIP_TYPES, compositionValidationError, validateTrackFeatures, type CompositionValidation, type CompositionValidationOptions };

const REQUIRED_PROPERTIES: Readonly<Record<string, readonly string[]>> = {
  video: ["src"],
  image: ["src"],
  audio: ["src"],
  sound: ["ref"],
  tts: ["text"],
  text: ["content", "fontSize"],
  shape: ["shapeType"],
  solid: ["color"],
  group: ["children"],
  scene: ["ref"],
  component: ["ref"],
  model3d: ["src"],
  chromakey: ["src"],
  meshwarp: ["src"],
  particle: ["params"],
  noise: ["params"],
  audioVisualizer: ["trackRef"],
  dataViz: ["data", "chartType"],
  sticker: ["emoji", "size"],
  "gradient-mesh": ["gridCols", "gridRows", "anchors"],
  text3d: ["content", "fontSize"],
  multiCamera: ["src", "cameras"],
};

/** Structural and registry validation for one resolved composition before rendering. */
export function validateComposition(
  composition: Composition,
  options: CompositionValidationOptions = {},
): CompositionValidation {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const fps = composition.fps;
  if (!Number.isFinite(fps) || fps <= 0) {
    errors.push(
      authoringIssue(AUTHORING_CODES.invalidComposition, `Composition "${composition.name}" has an invalid fps: ${fps}`, {
        trackName: undefined,
        hint: "Set fps to a positive number.",
      }),
    );
    return { composition: composition.name, valid: false, errors, warnings, checkedClips: 0 };
  }
  if (!Number.isInteger(composition.width) || composition.width <= 0 || !Number.isInteger(composition.height) || composition.height <= 0) {
    errors.push(
      authoringIssue(AUTHORING_CODES.invalidComposition, `Composition "${composition.name}" has an invalid resolution: ${composition.width}x${composition.height}`, {
        hint: "Width and height must be positive integers.",
      }),
    );
  }

  const conversion = createConversion(fps);
  const effects = options.effects ?? listEffects();
  const transitions = options.transitions ?? listTransitions();
  const effectSet = new Set(effects);
  const transitionSet = new Set(transitions);
  const tracks = composition.rootTimeline.tracks;
  const seenNames = new Map<string, number>();
  let checkedClips = 0;

  for (let trackIndex = 0; trackIndex < tracks.length; trackIndex++) {
    const track = tracks[trackIndex]!;
    if (track.name !== undefined) {
      const previous = seenNames.get(track.name);
      if (previous !== undefined) {
        errors.push(
          authoringIssue(AUTHORING_CODES.invalidComposition, `Duplicate track name "${track.name}" (tracks ${previous} and ${trackIndex})`, {
            trackName: track.name,
            hint: "Track names identify layers in diagnostics and transitions; make them unique.",
          }),
        );
      } else {
        seenNames.set(track.name, trackIndex);
      }
    }

    const spans = track.clips.map((clip) => computeClipSpan(clip as Clip, conversion));
    spans.sort((a, b) => a.startFrames - b.startFrames);

    for (const span of spans) {
      const clip = span.clip as Clip;
      const name = clipNameOf(clip);
      const type = (clip as { type: unknown }).type;
      checkedClips += 1;

      if (isInvalidTime(clip.start) || isInvalidTime(clip.end) || isInvalidTime(clip.duration)) {
        errors.push(
          issueAt(
            authoringIssue(AUTHORING_CODES.invalidComposition, `Clip "${name}" has a non-finite start, end or duration`, {
              hint: "Use finite seconds, timecodes or frame numbers.",
            }),
            name,
            track.name,
            span.startFrames,
            fps,
          ),
        );
        continue;
      }
      if (typeof type !== "string" || !CLIP_TYPES.has(type)) {
        errors.push(
          issueAt(
            authoringIssue(AUTHORING_CODES.invalidComposition, `Clip "${name}" has unknown type "${String(type)}"`, {
              hint: `Use one of: ${[...CLIP_TYPES].join(", ")}`,
            }),
            name,
            track.name,
            span.startFrames,
            fps,
          ),
        );
        continue;
      }
      if (span.declared) {
        errors.push(
          issueAt(
            authoringIssue(AUTHORING_CODES.invalidDuration, `Clip "${name}" has zero or negative duration`),
            name,
            track.name,
            span.startFrames,
            fps,
          ),
        );
        continue;
      }
      if ((span.rawStartFrames ?? span.startFrames) < 0) {
        errors.push(
          issueAt(
            authoringIssue(AUTHORING_CODES.outsideComposition, `Clip "${name}" starts before the composition start`),
            name,
            track.name,
            span.startFrames,
            fps,
          ),
        );
      }

      if (type === "component") {
        const expanded = expandComponentClip(clip as ComponentClip, 0, {
          registry: options.componentRegistry,
          fps,
          totalDuration: composition.duration,
        });
        if (!expanded) {
          errors.push(
            issueAt(
              authoringIssue(
                AUTHORING_CODES.invalidComposition,
                `Unsupported clip type "component" (clip "${name}"): flatten the component into the timeline or render it directly`,
                {
                  hint: "Register with defineComponent(), flatten the component into the timeline, or render it directly.",
                },
              ),
              name,
              track.name,
              span.startFrames,
              fps,
            ),
          );
          continue;
        }
        for (const child of expanded.group.children) {
          const childType = (child as { type: unknown }).type;
          const childName = clipNameOf(child);
          if (typeof childType !== "string" || !CLIP_TYPES.has(childType)) {
            errors.push(issueAt(authoringIssue(AUTHORING_CODES.invalidComposition, `Component "${name}" child "${childName}" has unknown type "${String(childType)}"`), name, track.name, span.startFrames, fps));
          }
          for (const ef of (child as VisualClip).effects ?? []) {
            if (!effectSet.has(ef.name)) {
              errors.push(issueAt(authoringIssue(AUTHORING_CODES.invalidComposition, `Clip "${childName}" references unknown effect "${ef.name}"`), childName, track.name, span.startFrames, fps));
            }
          }
          for (const key of ["transitionIn", "transitionOut"] as const) {
            const ref = (child as VisualClip)[key];
            if (ref && !transitionSet.has(ref.name)) {
              errors.push(issueAt(authoringIssue(AUTHORING_CODES.invalidComposition, `Clip "${childName}" references unknown ${key} "${ref.name}"`), childName, track.name, span.startFrames, fps));
            }
          }
        }
        continue;
      }

      if (type === "scene") {
        const sceneClip = clip as { ref?: string; timeline?: unknown };
        const scenes = composition.scenes as Record<string, unknown> | undefined;
        const hasNested = Boolean(sceneClip.timeline || (sceneClip.ref && scenes && scenes[sceneClip.ref]));
        if (!hasNested) {
          errors.push(
            issueAt(
              authoringIssue(
                AUTHORING_CODES.invalidComposition,
                `Clip "${name}" (scene) references unresolved scene "${sceneClip.ref ?? "unnamed"}": provide scene in composition or flatten the scene into the timeline or render it directly`,
                {
                  hint: "Provide the referenced scene in composition.scenes, or flatten the scene into the timeline or render it directly.",
                },
              ),
              name,
              track.name,
              span.startFrames,
              fps,
            ),
          );
          continue;
        }
      }

      for (const property of REQUIRED_PROPERTIES[type] ?? []) {
        if (type === "audio" && property === "src" && (clip as { buffer?: unknown }).buffer) continue;
        const value = (clip as unknown as Record<string, unknown>)[property];
        if (value === undefined || value === null || (typeof value === "string" && value.trim() === "")) {
          errors.push(
            issueAt(
              authoringIssue(AUTHORING_CODES.invalidComposition, `Clip "${name}" (${type}) is missing required property "${property}"`),
              name,
              track.name,
              span.startFrames,
              fps,
            ),
          );
        }
      }
      if (type === "svg" && !(clip as { content?: string }).content && !(clip as { src?: string }).src) {
        errors.push(
          issueAt(
            authoringIssue(AUTHORING_CODES.invalidComposition, `Clip "${name}" (svg) requires either "content" or "src"`),
            name,
            track.name,
            span.startFrames,
            fps,
          ),
        );
      }

      for (const effect of (clip as VisualClip).effects ?? []) {
        if (!effectSet.has(effect.name)) {
          errors.push(
            issueAt(
              authoringIssue(AUTHORING_CODES.invalidComposition, `Clip "${name}" references unknown effect "${effect.name}"`, {
                hint: `Available effects: ${effects.join(", ") || "none"}`,
              }),
              name,
              track.name,
              span.startFrames,
              fps,
            ),
          );
        }
      }
      for (const key of ["transitionIn", "transitionOut"] as const) {
        const ref = (clip as VisualClip)[key];
        if (ref && !transitionSet.has(ref.name)) {
          errors.push(
            issueAt(
              authoringIssue(AUTHORING_CODES.invalidComposition, `Clip "${name}" references unknown ${key} "${ref.name}"`, {
                hint: `Available transitions: ${transitions.join(", ") || "none"}`,
              }),
              name,
              track.name,
              span.startFrames,
              fps,
            ),
          );
        }
      }
    }

    if (track.kind !== "audio" && track.kind !== "folder") {
      for (let i = 1; i < spans.length; i += 1) {
        const previous = spans[i - 1]!;
        const current = spans[i]!;
        if (current.startFrames >= previous.endFrames) continue;
        const allowed =
          (current.clip as VisualClip).transitionIn !== undefined ||
          (previous.clip as VisualClip).transitionOut !== undefined ||
          (previous.clip as VisualClip).transitionIn !== undefined ||
          (current.clip as VisualClip).transitionOut !== undefined;
        if (allowed) continue;
        const name = clipNameOf(current.clip);
        errors.push(
          issueAt(
            authoringIssue(
              AUTHORING_CODES.overlappingClips,
              `Clip "${name}" overlaps the previous clip on track "${track.name ?? "unnamed"}"`,
              { hint: "Give the incoming clip a transitionIn or the outgoing clip a transitionOut to allow the overlap." },
            ),
            name,
            track.name,
            current.startFrames,
            fps,
          ),
        );
      }
    }
  }

  validateTrackFeatures(composition, conversion, errors);
  validateCompositionBoundary(composition, conversion, errors, warnings);
  validateSplitScreenLayout(composition, errors);

  return { composition: composition.name, valid: errors.length === 0, errors, warnings, checkedClips };
}
