import type { MainManifest } from "../core/types/index.js";
import type { ComponentRegistry } from "../core/define/component-registry.js";
import { createError, ErrorCode, type CinecodeError } from "../errors/index.js";

/** Validates `characterRefs`, `motionRefs`, and `character.componentId` bindings across `main.ts`. */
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
    for (const ref of timeline.characterRefs ?? []) {
      checkRef("timeline", timeline.id, ref, characterIds, "character", availableCharacters);
    }
    for (const ref of timeline.motionRefs ?? []) {
      checkRef("timeline", timeline.id, ref, motionIds, "motion", availableMotions);
    }
  }

  for (const scene of manifest.scenes ?? []) {
    for (const ref of scene.characterRefs ?? []) {
      checkRef("scene", scene.id, ref, characterIds, "character", availableCharacters);
    }
    for (const ref of scene.motionRefs ?? []) {
      checkRef("scene", scene.id, ref, motionIds, "motion", availableMotions);
    }
  }

  for (const character of manifest.characters ?? []) {
    for (const ref of character.motionRefs ?? []) {
      checkRef("character", character.id, ref, motionIds, "motion", availableMotions);
    }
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
