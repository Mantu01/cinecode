import type { MainManifest } from "../core/types/index.js";
import type { ComponentRegistry } from "../core/define/component-registry.js";
import { createError, ErrorCode, type CinecodeError } from "../errors/index.js";

export function validateCharacterAndMotionRefs(
  manifest: MainManifest,
  manifestPath: string,
  componentRegistry?: ComponentRegistry,
): readonly CinecodeError[] {
  const errors: CinecodeError[] = [];
  const characterIds = new Map((manifest.characters ?? []).map((c) => [c.id.toLowerCase(), c.id]));
  const motionIds = new Map((manifest.motions ?? []).map((m) => [m.id.toLowerCase(), m.id]));
  const availableCharacters = [...characterIds.values()].join(", ") || "none";
  const availableMotions = [...motionIds.values()].join(", ") || "none";

  const checkRef = (
    ownerKind: string,
    ownerId: string,
    ref: string,
    idMap: Map<string, string>,
    targetKind: string,
    available: string,
  ): void => {
    if (idMap.has(ref.toLowerCase())) return;
    errors.push(createError(
      ErrorCode.CC3007,
      { kind: `${targetKind} (referenced by ${ownerKind} "${ownerId}")`, id: ref, available },
      {
        location: { file: manifestPath, clip: ownerId },
        fixHint: `Register ${targetKind} "${ref}" in ${targetKind}s or fix reference in ${ownerKind} "${ownerId}"`,
      },
    ));
  };

  for (const timeline of manifest.timelines ?? []) {
    for (const ref of timeline.characterRefs ?? []) checkRef("timeline", timeline.id, ref, characterIds, "character", availableCharacters);
    for (const ref of timeline.motionRefs ?? []) checkRef("timeline", timeline.id, ref, motionIds, "motion", availableMotions);
  }
  for (const scene of manifest.scenes ?? []) {
    for (const ref of scene.characterRefs ?? []) checkRef("scene", scene.id, ref, characterIds, "character", availableCharacters);
    for (const ref of scene.motionRefs ?? []) checkRef("scene", scene.id, ref, motionIds, "motion", availableMotions);
  }
  for (const character of manifest.characters ?? []) {
    for (const ref of character.motionRefs ?? []) checkRef("character", character.id, ref, motionIds, "motion", availableMotions);
    if (character.componentId && componentRegistry && componentRegistry.size > 0 && !componentRegistry.has(character.componentId)) {
      errors.push(createError(
        ErrorCode.CC3007,
        {
          kind: `component (referenced by character "${character.id}")`,
          id: character.componentId,
          available: componentRegistry.list().join(", ") || "none",
        },
        {
          location: { file: manifestPath, clip: character.id },
          fixHint: `Register component "${character.componentId}" with defineComponent() or fix componentId on character "${character.id}".`,
        },
      ));
    }
  }

  return errors;
}

export interface ReferenceGraph {
  readonly audio: ReadonlySet<string>;
  readonly scenes: ReadonlySet<string>;
  readonly timelines: ReadonlySet<string>;
  readonly characters: ReadonlySet<string>;
  readonly motions: ReadonlySet<string>;
  readonly overridden: ReadonlyArray<{ readonly timeline: string; readonly scene: string }>;
}

export interface ReferenceReport {
  readonly graph: ReferenceGraph;
  readonly warnings: readonly CinecodeError[];
}

/** Which entries are referenced by timelines/scenes, and which scene refs a file overrides. */
export function buildReferenceGraph(manifest: MainManifest): ReferenceGraph {
  const audio = new Set<string>();
  const scenes = new Set<string>();
  const timelines = new Set<string>();
  const characters = new Set<string>();
  const motions = new Set<string>();
  const overridden: Array<{ timeline: string; scene: string }> = [];
  for (const timeline of manifest.timelines ?? []) {
    timelines.add(timeline.id.toLowerCase());
    for (const ref of timeline.audioRef ?? []) audio.add(ref.toLowerCase());
    for (const ref of timeline.characterRefs ?? []) characters.add(ref.toLowerCase());
    for (const ref of timeline.motionRefs ?? []) motions.add(ref.toLowerCase());
    for (const ref of timeline.sceneRefs ?? []) {
      scenes.add(ref.toLowerCase());
      if (timeline.file !== undefined) overridden.push({ timeline: timeline.id, scene: ref });
    }
  }
  for (const scene of manifest.scenes ?? []) {
    for (const ref of scene.characterRefs ?? []) characters.add(ref.toLowerCase());
    for (const ref of scene.motionRefs ?? []) motions.add(ref.toLowerCase());
  }
  for (const character of manifest.characters ?? []) {
    for (const ref of character.motionRefs ?? []) motions.add(ref.toLowerCase());
  }
  return { audio, scenes, timelines, characters, motions, overridden };
}

/** Warnings with entry ids: dead assets and references a file never compiles. */
export function referenceWarnings(manifest: MainManifest): CinecodeError[] {
  const graph = buildReferenceGraph(manifest);
  const warnings: CinecodeError[] = [];
  const reported = new Set<string>();

  const report = (kind: string, id: string, referenced: boolean, target: string): void => {
    if (referenced) return;
    const key = `${kind}:${id.toLowerCase()}`;
    if (reported.has(key)) return;
    reported.add(key);
    warnings.push(
      createError(
        ErrorCode.CC3009,
        { kind: `${kind} entry`, id },
        {
          fixHint: `No timeline references "${id}". It is still a valid standalone ${target} target, so reference it only if it belongs to a timeline.`,
          severity: "warning",
        },
      ),
    );
  };

  for (const entry of manifest.images ?? []) report("image", entry.id, false, "generate");
  for (const entry of manifest.audio ?? []) report("audio", entry.id, graph.audio.has(entry.id.toLowerCase()), "generate");
  for (const entry of manifest.scenes ?? []) report("scene", entry.id, graph.scenes.has(entry.id.toLowerCase()), "render");
  for (const entry of manifest.characters ?? []) report("character", entry.id, graph.characters.has(entry.id.toLowerCase()), "render");
  for (const entry of manifest.motions ?? []) report("motion", entry.id, graph.motions.has(entry.id.toLowerCase()), "render");
  for (const entry of graph.overridden) {
    warnings.push(
      createError(
        ErrorCode.CC3010,
        { timeline: entry.timeline, scene: entry.scene },
        { severity: "warning" },
      ),
    );
  }

  return warnings;
}
