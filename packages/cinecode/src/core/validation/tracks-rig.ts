import type { Clip, Timeline } from "../types/index.js";
import { AUTHORING_CODES, authoringIssue, type ValidationIssue } from "./errors.js";

export function detectDirectedCycle(
  nodeCount: number,
  nextOf: (index: number) => readonly number[],
): number | null {
  const state = new Uint8Array(nodeCount);
  const visit = (index: number): number | null => {
    state[index] = 1;
    for (const next of nextOf(index)) {
      if (state[next] === 1) return next;
      if (state[next] === 0) {
        const found = visit(next);
        if (found !== null) return found;
      }
    }
    state[index] = 2;
    return null;
  };
  for (let i = 0; i < nodeCount; i++) {
    if (state[i] === 0) {
      const cycleAt = visit(i);
      if (cycleAt !== null) return cycleAt;
    }
  }
  return null;
}

function validateClipRigList(
  clips: readonly Clip[],
  scopeLabel: string,
  errors: ValidationIssue[],
  outerKeys?: ReadonlySet<string>,
): void {
  const byKey = new Map<string, number>();
  for (let i = 0; i < clips.length; i++) {
    const rec = clips[i] as { id?: string; name?: string; type: string };
    const key = rec.id ?? rec.name;
    if (key && !byKey.has(key)) byKey.set(key, i);
  }

  for (let i = 0; i < clips.length; i++) {
    const raw = clips[i] as Clip & {
      id?: string;
      name?: string;
      parentId?: string;
      timeStep?: number;
      holdFrames?: number;
      timeScale?: number;
      children?: readonly Clip[];
    };
    const label = raw.id ?? raw.name ?? `${raw.type}[${i}]`;
    if (raw.timeStep !== undefined && (!Number.isInteger(raw.timeStep) || raw.timeStep < 1)) {
      errors.push(
        authoringIssue(
          AUTHORING_CODES.invalidComposition,
          `Clip "${label}" in ${scopeLabel} has invalid timeStep (${String(raw.timeStep)}); expected integer >= 1`,
          { clipName: label, hint: "Set timeStep to a positive integer such as 2 or 3." },
        ),
      );
    }
    if (raw.holdFrames !== undefined && (!Number.isInteger(raw.holdFrames) || raw.holdFrames < 1)) {
      errors.push(
        authoringIssue(
          AUTHORING_CODES.invalidComposition,
          `Clip "${label}" in ${scopeLabel} has invalid holdFrames (${String(raw.holdFrames)}); expected integer >= 1`,
          { clipName: label, hint: "Set holdFrames to a positive integer >= 1." },
        ),
      );
    }
    if (raw.timeScale !== undefined && (!Number.isFinite(raw.timeScale) || raw.timeScale <= 0)) {
      errors.push(
        authoringIssue(
          AUTHORING_CODES.invalidComposition,
          `Clip "${label}" in ${scopeLabel} has invalid timeScale (${String(raw.timeScale)}); expected finite > 0`,
          { clipName: label },
        ),
      );
    }
    if (raw.parentId !== undefined) {
      const selfKey = raw.id ?? raw.name;
      if (raw.parentId === selfKey) {
        errors.push(
          authoringIssue(
            AUTHORING_CODES.invalidComposition,
            `Clip "${label}" in ${scopeLabel} cannot set parentId to itself ("${raw.parentId}")`,
            { clipName: label, hint: "Reference another ancestor joint/bone clip id or remove parentId." },
          ),
        );
      } else if (!byKey.has(raw.parentId) && !(outerKeys?.has(raw.parentId))) {
        errors.push(
          authoringIssue(
            AUTHORING_CODES.invalidComposition,
            `Clip "${label}" in ${scopeLabel} references missing parentId "${raw.parentId}"`,
            { clipName: label, hint: "Ensure parentId references an existing clip id or name in the same group or timeline." },
          ),
        );
      }
    }
    if (raw.type === "group" && Array.isArray(raw.children)) {
      const mergedOuter = new Set<string>(outerKeys ?? []);
      for (const k of byKey.keys()) mergedOuter.add(k);
      validateClipRigList(raw.children, `${scopeLabel} -> group "${label}"`, errors, mergedOuter);
    }
  }

  const cycleIdx = detectDirectedCycle(clips.length, (i) => {
    const pid = (clips[i] as { parentId?: string }).parentId;
    if (pid === undefined) return [];
    const target = byKey.get(pid);
    return target !== undefined ? [target] : [];
  });
  if (cycleIdx !== null) {
    const c = clips[cycleIdx] as { id?: string; name?: string; type: string };
    const label = c.id ?? c.name ?? `${c.type}[${cycleIdx}]`;
    errors.push(
      authoringIssue(
        AUTHORING_CODES.invalidComposition,
        `Cyclic parentId hierarchy detected at clip "${label}" in ${scopeLabel}`,
        { clipName: label, hint: "Break the parentId cycle so the bone hierarchy forms a DAG." },
      ),
    );
  }
}

export function validateTimelineRigAndTiming(timeline: Timeline, scopeLabel: string, errors: ValidationIssue[]): void {
  const flatClips: Clip[] = [];
  for (const tr of timeline.tracks) {
    const tLabel = tr.id ?? tr.name ?? tr.kind ?? "track";
    if (tr.timeStep !== undefined && (!Number.isInteger(tr.timeStep) || tr.timeStep < 1)) {
      errors.push(
        authoringIssue(AUTHORING_CODES.invalidComposition, `Track "${tLabel}" has invalid timeStep (${String(tr.timeStep)})`, {
          trackName: tLabel,
        }),
      );
    }
    if (tr.holdFrames !== undefined && (!Number.isInteger(tr.holdFrames) || tr.holdFrames < 1)) {
      errors.push(
        authoringIssue(AUTHORING_CODES.invalidComposition, `Track "${tLabel}" has invalid holdFrames (${String(tr.holdFrames)})`, {
          trackName: tLabel,
        }),
      );
    }
    for (const c of tr.clips) flatClips.push(c as Clip);
  }
  validateClipRigList(flatClips, scopeLabel, errors);
}
