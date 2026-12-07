import type { SidechainConfig } from "../../audio/mixer.js";
import { parseDurationInput } from "../../core/time-input.js";
import { createError, ErrorCode } from "../../errors/index.js";
import type { AirAudioClip, AirContainerChild, AirDocument, AirNode, AirTimeValue } from "../schema.js";

export const DEFAULT_DECLICK_FADE_SEC = 0.01;

function parseSec(val: AirTimeValue | undefined, fps: number, pointer: string): number | undefined {
  if (val === undefined) return undefined;
  if (typeof val === "number") return val;
  const parsed = parseDurationInput(val, fps);
  if (!parsed.ok) {
    throw createError(ErrorCode.CC1305, { pointer, reason: `invalid duration "${val}"` });
  }
  return parsed.seconds;
}

function collectAudioRefs(air: AirDocument): Map<string, string> {
  const refs = new Map<string, string>();
  for (const tr of air.tracks) {
    let firstAudioName: string | undefined;
    const visit = (node: AirNode): void => {
      if (node.type === "audio") {
        const clipName = node.id ?? tr.id;
        if (!firstAudioName) firstAudioName = clipName;
        if (node.id) refs.set(node.id, clipName);
      } else if ("children" in node) {
        for (const child of node.children) visit(child);
      }
    };
    for (const clip of tr.clips) visit(clip);
    if (firstAudioName) refs.set(tr.id, firstAudioName);
  }
  return refs;
}

function planAudioNode(
  node: AirAudioClip,
  trackId: string,
  fps: number,
  containerEnd: number,
  refs: ReadonlyMap<string, string>,
  pointer: string,
): AirAudioClip {
  const start = parseSec(node.at ?? node.start, fps, pointer) ?? 0;
  let dur = parseSec(node.for ?? node.duration, fps, pointer) ?? 5;
  const offset = parseSec(node.offset, fps, pointer) ?? 0;

  let trimEndVal: number | undefined;
  let trimStartVal = offset;
  if (node.trim !== undefined) {
    if (typeof node.trim === "object") {
      const tStart = parseSec(node.trim.start, fps, pointer);
      const tEnd = parseSec(node.trim.end, fps, pointer);
      if (tStart !== undefined) trimStartVal = tStart;
      if (tEnd !== undefined) trimEndVal = tEnd;
    } else {
      const maxTrim = parseSec(node.trim, fps, pointer)!;
      dur = Math.min(dur, maxTrim);
      trimEndVal = trimStartVal + dur;
    }
  }

  if (start >= containerEnd - 1e-9) {
    throw createError(ErrorCode.CC1305, {
      pointer,
      reason: `audio clip starts at ${start}s which is past container end ${containerEnd}s`,
    });
  }

  let autoTrimmed = false;
  if (start + dur > containerEnd + 1e-6) {
    dur = containerEnd - start;
    autoTrimmed = true;
  }

  const fadeObj = typeof node.fade === "object" ? node.fade : undefined;
  const fadeAll = node.fade !== undefined && typeof node.fade !== "object" ? parseSec(node.fade, fps, pointer) : undefined;
  const rawIn = parseSec(node.fadeIn ?? fadeObj?.in, fps, pointer) ?? fadeAll ?? DEFAULT_DECLICK_FADE_SEC;
  const rawOut = parseSec(node.fadeOut ?? fadeObj?.out, fps, pointer) ?? fadeAll ?? DEFAULT_DECLICK_FADE_SEC;
  const halfDur = dur / 2;
  const fadeIn = Math.min(halfDur, Math.max(0, rawIn));
  const fadeOut = autoTrimmed
    ? Math.min(halfDur, Math.max(DEFAULT_DECLICK_FADE_SEC, rawOut))
    : Math.min(halfDur, Math.max(0, rawOut));

  if (node.duck && !refs.has(node.duck.source)) {
    throw createError(
      ErrorCode.CC1305,
      { pointer: `${pointer}/duck/source`, reason: `duck source "${node.duck.source}" does not match any audio track or clip` },
      { fixHint: "Reference an existing audio clip id or audio track id." },
    );
  }

  const rest: Record<string, unknown> = { ...node };
  delete rest.fade;
  delete rest.trim;
  delete rest.offset;
  return {
    ...(rest as unknown as typeof node),
    id: node.id ?? trackId,
    at: start,
    for: dur,
    ...(trimStartVal > 0 ? { offset: trimStartVal } : {}),
    ...(trimEndVal !== undefined ? { trim: { start: trimStartVal, end: trimEndVal } } : {}),
    fadeIn,
    fadeOut,
  };
}

export function resolveAudioPass(air: AirDocument): AirDocument {
  const refs = collectAudioRefs(air);
  const compEnd = parseSec(air.duration, air.fps, "/duration") ?? Number.POSITIVE_INFINITY;

  const tracks = air.tracks.map((tr, ti) => ({
    ...tr,
    clips: tr.clips.map((node, ci): AirNode => {
      const ptr = `/tracks/${ti}/clips/${ci}`;
      if (node.type === "audio") {
        return planAudioNode(node, tr.id, air.fps, compEnd, refs, ptr);
      }
      if ("children" in node) {
        const cStart = parseSec(node.at ?? node.start, air.fps, ptr) ?? 0;
        const cDur = parseSec(node.for ?? node.duration, air.fps, ptr);
        const cEnd = cDur !== undefined ? Math.min(compEnd, cStart + cDur) : compEnd;
        return {
          ...node,
          children: node.children.map((child, idx): AirContainerChild =>
            child.type === "audio"
              ? planAudioNode(child, tr.id, air.fps, Math.max(0, cEnd - cStart), refs, `${ptr}/children/${idx}`)
              : child,
          ),
        };
      }
      return node;
    }),
  }));

  return { ...air, tracks };
}

export function planAudioSidechains(air: AirDocument): SidechainConfig[] {
  const refs = collectAudioRefs(air);
  const configs: SidechainConfig[] = [];

  for (const tr of air.tracks) {
    const visit = (node: AirNode): void => {
      if (node.type === "audio" && node.duck) {
        const controller = refs.get(node.duck.source);
        if (controller) {
          const by = node.duck.by ?? 12;
          const threshold = node.duck.threshold ?? -30;
          const ratio = node.duck.ratio ?? (by <= 0 ? 1 : by >= 28 ? 20 : 30 / (30 - by));
          configs.push({
            targetTrackName: node.id ?? tr.id,
            sidechainTrackName: controller,
            threshold,
            ratio,
            attackMs: node.duck.attackMs ?? 10,
            releaseMs: node.duck.releaseMs ?? 120,
          });
        }
      } else if ("children" in node) {
        for (const child of node.children) visit(child);
      }
    };
    for (const clip of tr.clips) visit(clip);
  }
  return configs;
}
