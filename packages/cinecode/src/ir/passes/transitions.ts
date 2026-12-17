import { resolveFps } from "../../core/time/rational.js";
import { createError, ErrorCode } from "../../errors/index.js";
import { listTransitions } from "../../extensions/index.js";
import type { AirContainerNode, AirDocument, AirNode, AirTransitionNode } from "../schema.js";
import { parseAirSec } from "../lower-shared.js";

const parseSec = parseAirSec;

function assertKnownTransition(name: string, pointer: string): void {
  const available = listTransitions();
  if (!available.includes(name)) {
    throw createError(
      ErrorCode.CC1305,
      { pointer, reason: `unknown transition "${name}"` },
      { fixHint: `Use one of: ${available.join(", ")}.` },
    );
  }
}

function validateClipTransitions(node: AirNode, fps: number, pointer: string): void {
  if (node.type === "transition") return;
  if (node.transitionIn) assertKnownTransition(node.transitionIn.name, `${pointer}/transitionIn`);
  if (node.transitionOut) assertKnownTransition(node.transitionOut.name, `${pointer}/transitionOut`);
  if (node.transitionIn && node.transitionOut) {
    const dur = parseSec(node.for ?? node.duration, fps, pointer) ?? 0;
    const inDur = parseSec(node.transitionIn.duration, fps, `${pointer}/transitionIn`) ?? 0;
    const outDur = parseSec(node.transitionOut.duration, fps, `${pointer}/transitionOut`) ?? 0;
    if (inDur + outDur > dur + 1e-9) {
      throw createError(ErrorCode.CC1305, {
        pointer,
        reason: `transitionIn (${inDur}s) + transitionOut (${outDur}s) exceed clip duration (${dur}s)`,
      });
    }
  }
}

function flattenSequence(seq: AirContainerNode, fps: number, pointer: string): AirNode[] {
  const fpsRat = resolveFps(fps);
  const seqStart = parseSec(seq.at ?? seq.start, fps, pointer) ?? 0;
  const out: AirNode[] = [];
  let pending: AirTransitionNode | null = null;
  let prevEnd: number | null = null;

  for (let i = 0; i < seq.children.length; i += 1) {
    const child = seq.children[i]!;
    const childPtr = `${pointer}/children/${i}`;
    if (child.type === "transition") {
      assertKnownTransition(child.name, childPtr);
      if (prevEnd === null) {
        throw createError(ErrorCode.CC1305, { pointer: childPtr, reason: "transition requires a preceding clip" });
      }
      pending = child;
      continue;
    }

    const childClip = child as Exclude<AirNode, { type: "transition" }>;
    const childAt = (parseSec(childClip.at ?? childClip.start, fps, childPtr) ?? 0) + seqStart;
    const childDur = parseSec(childClip.for ?? childClip.duration, fps, childPtr) ?? 5;
    const seqRec = seq as unknown as Record<string, unknown>;
    const childRec = childClip as unknown as Record<string, unknown>;
    const inheritedEffects = Array.isArray(seqRec.effects)
      ? [...(seqRec.effects as unknown[]), ...(Array.isArray(childRec.effects) ? (childRec.effects as unknown[]) : [])]
      : childRec.effects;
    const inheritedBlend = childRec.blend ?? seqRec.blend;
    const inheritedBlendMode = childRec.blendMode ?? seqRec.blendMode;
    let updated: Exclude<AirNode, { type: "transition" }> = {
      ...childClip,
      at: childAt,
      for: childDur,
      ...(seq.opacity !== undefined ? { opacity: (childClip.opacity ?? 1) * seq.opacity } : {}),
      ...(inheritedEffects !== undefined ? { effects: inheritedEffects } : {}),
      ...(inheritedBlend !== undefined ? { blend: inheritedBlend } : {}),
      ...(inheritedBlendMode !== undefined ? { blendMode: inheritedBlendMode } : {}),
      ...(childRec.mask === undefined && seqRec.mask !== undefined ? { mask: seqRec.mask } : {}),
      ...(childRec.matte === undefined && seqRec.matte !== undefined ? { matte: seqRec.matte } : {}),
      ...(childRec.parentId === undefined && seqRec.parentId !== undefined ? { parentId: seqRec.parentId } : {}),
      ...(childRec.zIndex === undefined && seqRec.zIndex !== undefined ? { zIndex: seqRec.zIndex } : {}),
    } as Exclude<AirNode, { type: "transition" }>;

    if (pending) {
      const rawOverlap = prevEnd !== null && prevEnd > childAt ? prevEnd - childAt : undefined;
      const requested = parseSec(pending.duration ?? pending.for, fps, childPtr) ?? 1;
      const frames = Math.max(1, Math.round(((rawOverlap ?? requested) * fpsRat.num) / fpsRat.den));
      const exactDur = (frames * fpsRat.den) / fpsRat.num;
      updated = {
        ...updated,
        transitionIn: {
          name: pending.name,
          duration: exactDur,
          ...(pending.params ? { params: pending.params } : {}),
        },
      };
      pending = null;
    }

    validateClipTransitions(updated, fps, childPtr);
    out.push(updated);
    prevEnd = childAt + childDur;
  }

  if (pending) {
    throw createError(ErrorCode.CC1305, { pointer, reason: "transition requires a following clip" });
  }
  return out;
}

function resolveContainerTransitions(
  node: AirNode,
  fps: number,
  pointer: string,
  depth = 0,
): AirNode[] {
  if (depth > 32) {
    throw createError(ErrorCode.CC1305, { pointer, reason: "container nesting exceeds maximum depth of 32" });
  }
  if (node.type === "transition") return [node];
  if (!("children" in node)) {
    validateClipTransitions(node, fps, pointer);
    return [node];
  }
  if (node.type === "sequence") {
    const flattened = flattenSequence(node, fps, pointer);
    return flattened.flatMap((child, idx) =>
      child.type !== "transition" && "children" in child
        ? resolveContainerTransitions(child, fps, `${pointer}/children/${idx}`, depth + 1)
        : [child],
    );
  }
  validateClipTransitions(node, fps, pointer);
  const children = node.children.flatMap((c, idx) =>
    resolveContainerTransitions(c, fps, `${pointer}/children/${idx}`, depth + 1),
  ) as typeof node.children;
  return [{ ...node, children }];
}

/**
 * Resolves sequence transition nodes into overlapping track-level clips with frame-exact
 * transitionIn markers so the renderer's underlying compositor blends adjacent clips.
 */
export function resolveTransitionsPass(air: AirDocument): AirDocument {
  const tracks = air.tracks.map((tr, ti) => {
    const clips: AirNode[] = [];
    for (let ci = 0; ci < tr.clips.length; ci += 1) {
      const node = tr.clips[ci]!;
      const ptr = `/tracks/${ti}/clips/${ci}`;
      if (node.type === "transition") {
        throw createError(ErrorCode.CC1305, { pointer: ptr, reason: "transition node is only valid inside a sequence" });
      }
      clips.push(...resolveContainerTransitions(node, air.fps, ptr));
    }
    return { ...tr, clips };
  });

  return { ...air, tracks };
}
