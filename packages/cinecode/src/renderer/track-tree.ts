import type { AnyTrack, Composition, VisualClip } from "../core/types/index.js";
import { computeClipSpan } from "../core/validation/timeline.js";
import { createError, ErrorCode } from "../errors/index.js";
import { resolveBlendMode } from "./shapes-render.js";
import { resolveTrackEffectiveFrame } from "./rig-hierarchy.js";
import type { RenderContext } from "./engine-types.js";

export interface TrackNode {
  readonly index: number;
  readonly track: AnyTrack;
  readonly children: TrackNode[];
}

export interface HierarchyGraph {
  readonly nodes: readonly TrackNode[];
  readonly roots: readonly TrackNode[];
  readonly byKey: ReadonlyMap<string, TrackNode>;
  readonly anySolo: boolean;
  readonly soloAllowed: ReadonlySet<number>;
  readonly matteSources: ReadonlySet<number>;
}

/** Returns true when a composition requires folder hierarchy, track mattes, visibility, solo, or track blend compositing. */
export function needsHierarchicalTrackPass(composition: Composition): boolean {
  for (const track of composition.rootTimeline.tracks) {
    if (track.kind === "folder") return true;
    if (track.parentTrackId !== undefined) return true;
    if (track.trackMatte !== undefined) return true;
    if (track.visible === false || track.solo === true) return true;
    const blend = resolveBlendMode(track.blendMode ?? track.blend);
    if (blend !== "source-over") return true;
    for (const clip of track.clips) {
      if (clip.type === "adjustment" && (clip as { scope?: string }).scope === "folder") return true;
    }
  }
  return false;
}

export function buildHierarchy(tracks: readonly AnyTrack[]): HierarchyGraph {
  const nodes: TrackNode[] = tracks.map((track, index) => ({ index, track, children: [] }));
  const byKey = new Map<string, TrackNode>();
  for (const node of nodes) {
    if (node.track.id) byKey.set(node.track.id, node);
  }
  for (const node of nodes) {
    if (node.track.name && !byKey.has(node.track.name)) byKey.set(node.track.name, node);
  }
  const roots: TrackNode[] = [];
  for (const node of nodes) {
    const pid = node.track.parentTrackId;
    const parent = pid !== undefined ? byKey.get(pid) : undefined;
    if (parent === node) {
      const label = node.track.id ?? node.track.name ?? String(node.index);
      throw createError(
        ErrorCode.CC3007,
        { kind: "parentTrackId", id: pid!, available: "acyclic parentTrackId hierarchy" },
        { fixHint: `Break cyclic parentTrackId chain: ${label} -> ${label}` },
      );
    }
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  for (const node of nodes) {
    const seen = new Set<TrackNode>();
    const chain: string[] = [];
    let cursor: TrackNode | undefined = node;
    while (cursor) {
      const label = cursor.track.id ?? cursor.track.name ?? String(cursor.index);
      if (seen.has(cursor)) {
        const cycleStart = chain.indexOf(label);
        const cyclePath = [...chain.slice(Math.max(0, cycleStart)), label].join(" -> ");
        throw createError(
          ErrorCode.CC3007,
          { kind: "parentTrackId", id: label, available: "acyclic parentTrackId hierarchy" },
          { fixHint: `Break cyclic parentTrackId chain: ${cyclePath}` },
        );
      }
      seen.add(cursor);
      chain.push(label);
      const nextParentId: string | undefined = cursor.track.parentTrackId;
      cursor = nextParentId !== undefined ? byKey.get(nextParentId) : undefined;
    }
  }
  const propagateDepth = (node: TrackNode, pDepth?: number, pParallax?: AnyTrack["parallax"]): void => {
    const effDepth = node.track.depth ?? pDepth;
    const effParallax = node.track.parallax ?? pParallax;
    if ((node.track.depth === undefined && effDepth !== undefined) || (node.track.parallax === undefined && effParallax !== undefined)) {
      (node as { track: AnyTrack }).track = {
        ...node.track,
        ...(effDepth !== undefined ? { depth: effDepth } : {}),
        ...(effParallax !== undefined ? { parallax: effParallax } : {}),
      } as AnyTrack;
    }
    for (const child of node.children) propagateDepth(child, effDepth, effParallax);
  };
  for (const root of roots) propagateDepth(root);

  let anySolo = false;
  const matteSources = new Set<number>();
  for (const node of nodes) {
    const t = node.track;
    if (t.kind !== "audio" && t.kind !== "subtitle" && t.solo === true) anySolo = true;
    if (t.trackMatte !== undefined) {
      const m = byKey.get(t.trackMatte.trackId);
      if (m) matteSources.add(m.index);
    }
  }

  const soloAllowed = new Set<number>();
  const walkSolo = (node: TrackNode, inherited: boolean): boolean => {
    const active = inherited || node.track.solo === true;
    let childSolo = false;
    for (const child of node.children) {
      if (walkSolo(child, active)) childSolo = true;
    }
    const kept = !anySolo || active || childSolo;
    if (kept) soloAllowed.add(node.index);
    return active || childSolo;
  };
  for (const root of roots) walkSolo(root, false);

  return { nodes, roots, byKey, anySolo, soloAllowed, matteSources };
}

export function activeVisualClipsForTrack(track: AnyTrack, context: RenderContext): readonly VisualClip[] {
  const trackFrame = resolveTrackEffectiveFrame(context.frame, track, context.conversion);
  if (trackFrame === null) return [];
  const ordered = track.clips
    .map((clip, order) => ({ clip, order, span: computeClipSpan(clip as never, context.conversion) }))
    .filter((e) => e.span.startFrames <= trackFrame && trackFrame < e.span.endFrames && (e.clip as VisualClip).muted !== true)
    .sort((a, b) => a.span.startFrames - b.span.startFrames || a.order - b.order);
  return ordered.map((e) => e.clip as VisualClip);
}

export function hasFolderScopedAdjustment(node: TrackNode, context: RenderContext): boolean {
  for (const child of node.children) {
    if (child.track.kind === "folder") continue;
    for (const clip of activeVisualClipsForTrack(child.track, context)) {
      if (clip.type === "adjustment" && (clip as { scope?: string }).scope === "folder") return true;
    }
  }
  return false;
}

export function shouldSkipTrackOutput(graph: HierarchyGraph, node: TrackNode, asMatte: boolean): boolean {
  const t = node.track;
  if (t.kind === "audio" || t.kind === "subtitle" || t.muted === true) return true;
  if (!asMatte) {
    if (t.visible === false) return true;
    if (graph.anySolo && !graph.soloAllowed.has(node.index)) return true;
    if (graph.matteSources.has(node.index) && t.visible !== true) return true;
  }
  return false;
}

/** Returns true when a track or descendant folder contains at least one active visible clip on `context.frame`. */
export function hasVisibleActiveContent(
  graph: HierarchyGraph,
  node: TrackNode,
  context: RenderContext,
  asMatte: boolean,
): boolean {
  if (shouldSkipTrackOutput(graph, node, asMatte)) return false;
  if (node.track.kind !== "folder") {
    return activeVisualClipsForTrack(node.track, context).length > 0;
  }
  return node.children.some((child) => hasVisibleActiveContent(graph, child, context, false));
}
