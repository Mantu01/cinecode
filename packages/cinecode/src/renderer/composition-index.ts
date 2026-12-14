import type { Composition, VisualClip } from "../core/types/index.js";
import { compositionConversion, compositionTotalFrames } from "../core/time/index.js";
import { computeClipSpan } from "../core/validation/index.js";
import { collectCompositionVisualClips } from "./rig-hierarchy.js";
import { EMPTY_CLIPS, type ClipSpanInterval, type CompositionIndex, type TrackSpanIndex } from "./engine-types.js";
import { getFallbackSession, type RenderSession } from "./session.js";

function buildTrackSpanIndex(trackIndex: number, spans: readonly ClipSpanInterval[]): TrackSpanIndex {
  const n = spans.length;
  let cap = 1;
  while (cap < n) cap <<= 1;
  const treeMaxEnd = new Float64Array(2 * cap);
  treeMaxEnd.fill(-Infinity);
  for (let i = 0; i < n; i++) {
    treeMaxEnd[cap + i] = spans[i]!.endFrames;
  }
  for (let k = cap - 1; k >= 1; k--) {
    const left = treeMaxEnd[k << 1]!;
    const right = treeMaxEnd[(k << 1) | 1]!;
    treeMaxEnd[k] = left > right ? left : right;
  }
  return { trackIndex, spans, cap, treeMaxEnd };
}

/** Builds an $O(M \log M)$ interval tree composition index and precomputed visual rig clip list. */
export function buildCompositionIndex(composition: Composition): CompositionIndex {
  const conversion = compositionConversion(composition);
  const trackByClip = new Map<VisualClip, number>();
  const trackSpans: TrackSpanIndex[] = [];
  const totalFrames = compositionTotalFrames(composition);
  const allVisualClips = collectCompositionVisualClips(composition);

  const tracks = composition.rootTimeline.tracks;
  for (let trackIndex = 0; trackIndex < tracks.length; trackIndex++) {
    const track = tracks[trackIndex]!;
    if (track.kind === "audio" || track.kind === "subtitle" || track.kind === "folder") continue;
    if (track.muted === true) continue;
    const ordered = track.clips
      .map((clip, order) => ({ clip, order, span: computeClipSpan(clip as never, conversion) }))
      .sort((a, b) => a.span.startFrames - b.span.startFrames || a.order - b.order);
    const spans: ClipSpanInterval[] = [];
    for (const { clip, span } of ordered) {
      if ((clip as VisualClip).muted === true || clip.type === "camera2d") continue;
      trackByClip.set(clip, trackIndex);
      if (span.endFrames > span.startFrames) {
        spans.push({ clip, startFrames: span.startFrames, endFrames: span.endFrames });
      }
    }
    if (spans.length > 0) {
      trackSpans.push(buildTrackSpanIndex(trackIndex, spans));
    }
  }

  return { totalFrames, trackByClip, trackSpans, allVisualClips };
}

/** Queries active clips at `frame` in $O(\log M + K)$ worst-case time in exact `(trackIndex, startFrames, order)` Z-order. */
export function getActiveClipsAtFrame(index: CompositionIndex, frame: number): VisualClip[] {
  if (!Number.isFinite(frame)) return EMPTY_CLIPS;
  if (index.lastFrame === frame && index.lastClips !== undefined) {
    return index.lastClips;
  }
  const active: VisualClip[] = [];
  for (let t = 0; t < index.trackSpans.length; t++) {
    const trackIndex = index.trackSpans[t]!;
    const { spans, cap, treeMaxEnd } = trackIndex;
    const n = spans.length;
    const visit = (node: number, l: number, r: number): void => {
      if (l >= n || treeMaxEnd[node]! <= frame || spans[l]!.startFrames > frame) return;
      if (l === r) {
        active.push(spans[l]!.clip);
        return;
      }
      const mid = (l + r) >> 1;
      visit(node << 1, l, mid);
      visit((node << 1) | 1, mid + 1, r);
    };
    visit(1, 0, cap - 1);
  }
  index.lastFrame = frame;
  index.lastClips = active;
  return active;
}

export function getCompositionIndex(composition: Composition, session?: RenderSession): CompositionIndex {
  const indexCache = (session ?? getFallbackSession()).indexCache;
  let index = indexCache.get(composition as unknown as object);
  if (!index) {
    index = buildCompositionIndex(composition);
    indexCache.set(composition as unknown as object, index);
  }
  return index;
}

/** Returns cached visual clips across the composition without per-frame recursive traversal. */
export function getCompositionVisualClips(composition: Composition, session?: RenderSession): readonly VisualClip[] {
  return getCompositionIndex(composition, session).allVisualClips;
}
