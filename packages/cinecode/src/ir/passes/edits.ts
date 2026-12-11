import { parseDurationInput } from "../../core/time-input.js";
import { createError, ErrorCode } from "../../errors/index.js";
import type { AirDocument, AirEditOp, AirLeafNode, AirNode, AirTimeValue, AirTrack } from "../schema.js";

interface Segment {
  readonly sourceStart: number;
  readonly sourceEnd: number | undefined;
  readonly duration: number;
  readonly speed: number;
}

function parseSec(val: AirTimeValue | undefined, fps: number, pointer: string): number | undefined {
  if (val === undefined) return undefined;
  if (typeof val === "number") return val;
  const parsed = parseDurationInput(val, fps);
  if (!parsed.ok) {
    throw createError(ErrorCode.CC1305, { pointer, reason: `invalid duration "${val}"` });
  }
  return parsed.seconds;
}

function splitAt(segments: readonly Segment[], t: number): readonly Segment[] {
  const out: Segment[] = [];
  let cursor = 0;
  for (const seg of segments) {
    const segEnd = cursor + seg.duration;
    if (t > cursor + 1e-9 && t < segEnd - 1e-9) {
      const leftDur = t - cursor;
      const rightDur = segEnd - t;
      const midSource = seg.sourceStart + leftDur * seg.speed;
      out.push({ sourceStart: seg.sourceStart, sourceEnd: midSource, duration: leftDur, speed: seg.speed });
      out.push({ sourceStart: midSource, sourceEnd: seg.sourceEnd, duration: rightDur, speed: seg.speed });
    } else {
      out.push(seg);
    }
    cursor = segEnd;
  }
  return out;
}

function applySpeedRange(
  segments: readonly Segment[],
  factor: number,
  from: number,
  to: number,
): readonly Segment[] {
  let split = splitAt(segments, from);
  split = splitAt(split, to);
  const out: Segment[] = [];
  let cursor = 0;
  for (const seg of split) {
    const segEnd = cursor + seg.duration;
    const mid = (cursor + segEnd) / 2;
    if (mid > from && mid < to) {
      out.push({ ...seg, duration: seg.duration / factor, speed: seg.speed * factor });
    } else {
      out.push(seg);
    }
    cursor = segEnd;
  }
  return out;
}

function removeRange(segments: readonly Segment[], from: number, to: number): readonly Segment[] {
  let split = splitAt(segments, from);
  split = splitAt(split, to);
  const out: Segment[] = [];
  let cursor = 0;
  for (const seg of split) {
    const segEnd = cursor + seg.duration;
    const mid = (cursor + segEnd) / 2;
    if (mid <= from || mid >= to) out.push(seg);
    cursor = segEnd;
  }
  return out;
}

function rewriteMediaNode(
  node: Extract<AirLeafNode, { type: "video" | "audio" }>,
  trackId: string,
  fps: number,
  pointer: string,
  extraTracks: AirTrack[],
): AirNode {
  const edits = node.edits;
  if (!edits || edits.length === 0) return node;

  const baseStart =
    node.type === "video"
      ? (parseSec(node.trimStart, fps, pointer) ?? 0)
      : (parseSec(node.offset, fps, pointer) ?? 0);
  const baseEnd = node.type === "video" ? parseSec(node.trimEnd, fps, pointer) : undefined;
  const baseSpeed = node.speed ?? 1;
  const baseDur = parseSec(node.for ?? node.duration, fps, pointer) ?? (baseEnd !== undefined ? (baseEnd - baseStart) / baseSpeed : 5);

  let segments: readonly Segment[] = [{ sourceStart: baseStart, sourceEnd: baseEnd, duration: baseDur, speed: baseSpeed }];
  let replaceAudio = false;

  for (let i = 0; i < edits.length; i += 1) {
    const op: AirEditOp = edits[i]!;
    const totalDur = segments.reduce((sum, s) => sum + s.duration, 0);

    if (op.op === "trim") {
      const s = parseSec(op.start, fps, `${pointer}/edits/${i}`) ?? 0;
      const e = parseSec(op.end, fps, `${pointer}/edits/${i}`) ?? 0;
      if (s < 0 || e <= s) {
        throw createError(ErrorCode.CC1305, { pointer, reason: `invalid trim range [${s}, ${e}]` });
      }
      segments = [{ sourceStart: baseStart + s, sourceEnd: baseStart + e, duration: (e - s) / baseSpeed, speed: baseSpeed }];
    } else if (op.op === "split") {
      const t = parseSec(op.at, fps, `${pointer}/edits/${i}`) ?? 0;
      if (t <= 0 || t >= totalDur) {
        throw createError(ErrorCode.CC1305, { pointer, reason: `split time ${t}s is outside clip duration ${totalDur}s` });
      }
      segments = splitAt(segments, t);
    } else if (op.op === "remove") {
      const a = parseSec(op.from, fps, `${pointer}/edits/${i}`) ?? 0;
      const b = parseSec(op.to, fps, `${pointer}/edits/${i}`) ?? 0;
      if (a < 0 || b <= a || b > totalDur + 1e-9) {
        throw createError(ErrorCode.CC1305, { pointer, reason: `invalid remove range [${a}, ${b}] for duration ${totalDur}s` });
      }
      segments = removeRange(segments, a, b);
    } else if (op.op === "speed") {
      if (op.factor <= 0) {
        throw createError(ErrorCode.CC1305, { pointer, reason: `speed factor must be positive, got ${op.factor}` });
      }
      const from = parseSec(op.from, fps, `${pointer}/edits/${i}`) ?? 0;
      const to = parseSec(op.to, fps, `${pointer}/edits/${i}`) ?? totalDur;
      if (from < 0 || to <= from || to > totalDur + 1e-9) {
        throw createError(ErrorCode.CC1305, { pointer, reason: `invalid speed range [${from}, ${to}] for duration ${totalDur}s` });
      }
      segments = applySpeedRange(segments, op.factor, from, to);
    } else if (op.op === "overlay") {
      const clipAt = parseSec(node.at ?? node.start, fps, pointer) ?? 0;
      const ovAt = clipAt + (parseSec(op.at, fps, `${pointer}/edits/${i}`) ?? 0);
      const ovFor = parseSec(op.for, fps, `${pointer}/edits/${i}`) ?? totalDur;
      const ovTrackId = op.track ?? `${trackId}-overlay-${extraTracks.length + 1}`;
      extraTracks.push({
        id: ovTrackId,
        kind: "video",
        clips: [
          {
            type: "video",
            src: op.src,
            at: ovAt,
            for: ovFor,
            ...(op.replaceAudio ? {} : { volume: 0 }),
          },
        ],
      });
      if (op.replaceAudio) replaceAudio = true;
    }
  }

  if (segments.length === 0) {
    throw createError(ErrorCode.CC1305, { pointer, reason: "edit operations removed entire clip" });
  }

  const toLeaf = (seg: Segment, keepIdentity: boolean): AirLeafNode => {
    const rest: Record<string, unknown> = { ...node };
    delete rest.edits;
    delete rest.id;
    delete rest.at;
    delete rest.start;
    delete rest.for;
    delete rest.duration;
    const identity = keepIdentity
      ? {
          ...(node.id ? { id: node.id } : {}),
          ...(node.at !== undefined ? { at: node.at } : {}),
          ...(node.start !== undefined ? { start: node.start } : {}),
        }
      : {};
    if (node.type === "video") {
      return {
        ...(rest as Omit<typeof node, "edits" | "id" | "at" | "start" | "for" | "duration">),
        ...identity,
        for: seg.duration,
        trimStart: seg.sourceStart,
        ...(seg.sourceEnd !== undefined ? { trimEnd: seg.sourceEnd } : {}),
        ...(seg.speed !== 1 ? { speed: seg.speed } : {}),
        ...(replaceAudio ? { volume: 0 } : {}),
      };
    }
    return {
      ...(rest as Omit<typeof node, "edits" | "id" | "at" | "start" | "for" | "duration">),
      ...identity,
      for: seg.duration,
      offset: seg.sourceStart,
      ...(seg.sourceEnd !== undefined ? { trim: { start: seg.sourceStart, end: seg.sourceEnd } } : {}),
      ...(seg.speed !== 1 ? { speed: seg.speed } : {}),
    };
  };

  if (segments.length === 1) return toLeaf(segments[0]!, true);

  return {
    type: "sequence",
    ...(node.id ? { id: node.id } : {}),
    ...(node.at !== undefined ? { at: node.at } : {}),
    children: segments.map((seg) => toLeaf(seg, false)),
  };
}

function rewriteNode(
  node: AirNode,
  trackId: string,
  fps: number,
  ptr: string,
  extraTracks: AirTrack[],
  depth = 0,
): AirNode {
  if (depth > 32) {
    throw createError(ErrorCode.CC1305, { pointer: ptr, reason: "container nesting exceeds maximum depth of 32" });
  }
  if ("children" in node) {
    return {
      ...node,
      children: node.children.map((child, idx) =>
        rewriteNode(child, trackId, fps, `${ptr}/children/${idx}`, extraTracks, depth + 1) as typeof child,
      ),
    };
  }
  if (node.type === "video" || node.type === "audio") {
    return rewriteMediaNode(node, trackId, fps, ptr, extraTracks);
  }
  return node;
}

export function resolveEditsPass(air: AirDocument): AirDocument {
  const extraTracks: AirTrack[] = [];
  const tracks = air.tracks.map((tr, ti) => ({
    ...tr,
    clips: tr.clips.map((node, ci): AirNode => rewriteNode(node, tr.id, air.fps, `/tracks/${ti}/clips/${ci}`, extraTracks)),
  }));

  return { ...air, tracks: [...tracks, ...extraTracks] };
}
