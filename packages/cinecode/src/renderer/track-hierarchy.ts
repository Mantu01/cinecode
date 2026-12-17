import type { Canvas, SKRSContext2D } from "@napi-rs/canvas";
import type { AnyTrack, Composition, TrackMatteSpec, VisualClip } from "../core/types/index.js";
import { resolveClipKeyframes } from "../core/keyframes/engine.js";
import { createError, ErrorCode } from "../errors/index.js";
import {
  clearCanvas,
  compositeLayers,
  type CompositeClipRect,
  type Matte,
} from "./composite/engine.js";
import type { CanvasPoolEntry } from "./pool.js";
import { createDefaultTransform } from "./shapes/index.js";
import { resolveBlendMode } from "./shapes-render.js";
import { drawClip } from "./clip-dispatch.js";
import type { DrawClipFn } from "./clip-matte.js";
import { applyEffects } from "./clip-effects.js";
import { resolveFrameCamera2D } from "./camera-2d.js";
import { renderAdjustmentClipLayer } from "./adjustment-layer.js";
import { renderStaticDirectClip } from "./static-cache.js";
import { planFrameClips, renderLayerClip } from "./plan.js";
import { collectCompositionVisualClips, resolveTrackEffectiveFrame } from "./rig-hierarchy.js";
import { applyMatrixToContext } from "./transform-matrix.js";
import type { RenderContext } from "./engine-types.js";
import {
  activeVisualClipsForTrack,
  buildHierarchy,
  needsHierarchicalTrackPass,
  hasFolderScopedAdjustment,
  hasVisibleActiveContent,
  shouldSkipTrackOutput,
  type TrackNode,
} from "./track-tree.js";

/** Renders hierarchical folders, track mattes, solo/visible states, and folder adjustments with injected clip draw callback. */
export async function renderTrackHierarchyWithDraw(
  targetCtx: SKRSContext2D,
  composition: Composition,
  context: RenderContext,
  seed: number,
  compositeClip: CompositeClipRect | null,
  drawClipFn: DrawClipFn,
  allowStaticDirect = true,
): Promise<void> {
  const graph = buildHierarchy(composition.rootTimeline.tracks);
  const scale = context.resolutionScale ?? 1;
  const width = composition.width;
  const height = composition.height;
  const physW = Math.max(1, Math.round(width * scale));
  const physH = Math.max(1, Math.round(height * scale));
  const matteCache = new Map<number, Canvas>();
  const pooledMatteEntries: CanvasPoolEntry[] = [];
  const fullRect = { x: 0, y: 0, width: physW, height: physH };
  const allVisualClips = context.session?.indexCache.get(composition as unknown as object)?.allVisualClips
    ?? collectCompositionVisualClips(composition);

  let drawPair: [Canvas, Canvas] | null = null;
  let drawCursor = 0;
  const getScratchCanvas = (): Canvas => {
    if (!drawPair) drawPair = context.session.getDrawBuffers(physW, physH);
    const chosen = drawPair[drawCursor]!;
    drawCursor = drawCursor === 0 ? 1 : 0;
    return chosen;
  };

  const renderClipsOnTrack = async (
    destCtx: SKRSContext2D,
    track: AnyTrack,
    trackIndex: number,
    clips: readonly VisualClip[],
    ignoreTrackBlendAndOpacity: boolean,
  ): Promise<void> => {
    if (clips.length === 0) return;
    const effectiveTrack = ignoreTrackBlendAndOpacity
      ? ({ ...track, opacity: 1, blend: undefined, blendMode: undefined } as AnyTrack)
      : track;
    const trackByClip = new Map<VisualClip, number>();
    for (const c of clips) trackByClip.set(c, 0);
    const planned = planFrameClips(clips, trackByClip, [effectiveTrack], context, context.planner ?? "direct", allVisualClips);
    let underlying: Canvas | null = null;
    for (const item of planned) {
      const remapped = { ...item, trackIndex, track: effectiveTrack };
      if (remapped.mode === "direct") {
        if (allowStaticDirect && scale === 1 && remapped.clipContext === undefined && remapped.ancestorMatrix === undefined && await renderStaticDirectClip(destCtx, remapped.activeClip, remapped.opacity, context, seed, compositeClip)) {
          underlying = null;
          continue;
        }
        destCtx.save();
        if (compositeClip) {
          destCtx.beginPath();
          destCtx.rect(compositeClip.x, compositeClip.y, compositeClip.width, compositeClip.height);
          destCtx.clip();
        }
        const tOpacity = typeof effectiveTrack.opacity === "number" ? effectiveTrack.opacity : 1;
        if (tOpacity < 1) destCtx.globalAlpha = tOpacity;
        if (remapped.ancestorMatrix) applyMatrixToContext(destCtx, remapped.ancestorMatrix);
        await drawClipFn(destCtx, remapped.activeClip, remapped.clipContext ?? context, seed, "direct");
        destCtx.restore();
        underlying = null;
      } else {
        underlying = await renderLayerClip(destCtx, getScratchCanvas, remapped, context, seed, underlying, compositeClip);
      }
    }
  };

  const resolveMatte = async (spec: TrackMatteSpec, visiting: Set<number>): Promise<Matte | undefined> => {
    const target = graph.byKey.get(spec.trackId);
    if (!target || target.track.muted === true) return undefined;
    let source = matteCache.get(target.index);
    if (!source) {
      if (visiting.has(target.index)) {
        throw createError(
          ErrorCode.CC3007,
          { kind: "trackMatte", id: spec.trackId, available: "acyclic track matte reference" },
          { fixHint: `Break cyclic trackMatte reference chain involving "${spec.trackId}".` },
        );
      }
      const entry = context.session.acquireBoundedLayer(physW, physH, { dirty: fullRect });
      clearCanvas(entry.ctx, physW, physH);
      entry.ctx.setTransform(scale, 0, 0, scale, 0, 0);
      await renderNode(entry.ctx, target, true, visiting);
      source = entry.canvas;
      matteCache.set(target.index, source);
      pooledMatteEntries.push(entry);
    }
    return { kind: spec.mode, source };
  };

  const renderPassthroughFolderWithAdjustment = async (
    destCtx: SKRSContext2D,
    folder: TrackNode,
    visiting: Set<number>,
  ): Promise<void> => {
    const segEntry = context.session.acquireBoundedLayer(physW, physH, { dirty: fullRect });
    const segCanvas = segEntry.canvas;
    const segCtx = segEntry.ctx;
    clearCanvas(segCtx, physW, physH);
    segCtx.setTransform(scale, 0, 0, scale, 0, 0);
    let lastAdjChild = -1;
    for (let i = 0; i < folder.children.length; i++) {
      const child = folder.children[i]!;
      if (shouldSkipTrackOutput(graph, child, false) || child.track.kind === "folder") continue;
      if (activeVisualClipsForTrack(child.track, context).some((c) => c.type === "adjustment" && (c as { scope?: string }).scope === "folder")) {
        lastAdjChild = i;
      }
    }
    let flushed = false;
    const flushSegment = () => {
      if (flushed) return;
      flushed = true;
      compositeLayers(
        destCtx,
        [{ canvas: segCanvas, opacity: 1, blendMode: "source-over", transform: createDefaultTransform(), sourceRect: fullRect, destRect: { x: 0, y: 0, width, height } }],
        width,
        height,
        compositeClip ?? undefined,
        context.session,
      );
    };
    try {
      for (let i = 0; i < folder.children.length; i++) {
        const child = folder.children[i]!;
        if (i > lastAdjChild) flushSegment();
        const target = i <= lastAdjChild ? segCtx : destCtx;
        if (shouldSkipTrackOutput(graph, child, false)) continue;
        if (child.track.kind === "folder") {
          await renderNode(target, child, false, visiting);
          continue;
        }
        const clips = activeVisualClipsForTrack(child.track, context);
        const hasFolderAdj = clips.some((c) => c.type === "adjustment" && (c as { scope?: string }).scope === "folder");
        if (!hasFolderAdj) {
          await renderNode(target, child, false, visiting);
          continue;
        }
        const trackOpacity = typeof child.track.opacity === "number" ? child.track.opacity : 1;
        const childTrackFrame = resolveTrackEffectiveFrame(context.frame, child.track, context.conversion) ?? context.frame;
        for (const raw of clips) {
          const active = resolveClipKeyframes(raw, childTrackFrame, composition.fps);
          if (active.type === "adjustment" && (active as { scope?: string }).scope === "folder") {
            await renderAdjustmentClipLayer({
              targetCtx: segCtx,
              captureCanvas: segCanvas,
              clip: active,
              track: child.track,
              opacity: (active.opacity ?? 1) * trackOpacity,
              context,
              seed,
              drawClipFn,
              compositeClip,
            });
          } else {
            await renderClipsOnTrack(target, child.track, child.index, [raw], false);
          }
        }
      }
      flushSegment();
    } finally {
      context.session.releaseBoundedLayer(segEntry);
    }
  };

  const renderNode = async (
    destCtx: SKRSContext2D,
    node: TrackNode,
    asMatte: boolean,
    visiting: Set<number>,
  ): Promise<void> => {
    if (shouldSkipTrackOutput(graph, node, asMatte)) return;
    visiting.add(node.index);
    try {
      const track = node.track;
      const trackOpacity = typeof track.opacity === "number" ? track.opacity : 1;
      const trackBlend = resolveBlendMode(track.blendMode ?? track.blend);
      const trackMatte = track.trackMatte ? await resolveMatte(track.trackMatte, visiting) : undefined;

      if (track.kind === "folder") {
        const isolated =
          asMatte ||
          track.compositing === "isolated" ||
          trackMatte !== undefined ||
          trackBlend !== "source-over" ||
          trackOpacity < 1;
        if (!isolated) {
          if (hasFolderScopedAdjustment(node, context)) {
            await renderPassthroughFolderWithAdjustment(destCtx, node, visiting);
          } else {
            for (const child of node.children) await renderNode(destCtx, child, false, visiting);
          }
          return;
        }
        if (!hasVisibleActiveContent(graph, node, context, asMatte)) return;
        const folderEntry = context.session.acquireBoundedLayer(physW, physH, { dirty: fullRect });
        try {
          clearCanvas(folderEntry.ctx, physW, physH);
          folderEntry.ctx.setTransform(scale, 0, 0, scale, 0, 0);
          for (const child of node.children) await renderNode(folderEntry.ctx, child, false, visiting);
          compositeLayers(
            destCtx,
            [{ canvas: folderEntry.canvas, opacity: trackOpacity, blendMode: asMatte ? "source-over" : trackBlend, transform: createDefaultTransform(), matte: trackMatte, sourceRect: fullRect, destRect: { x: 0, y: 0, width, height } }],
            width,
            height,
            compositeClip ?? undefined,
            context.session,
          );
        } finally {
          context.session.releaseBoundedLayer(folderEntry);
        }
        return;
      }

      const clips = activeVisualClipsForTrack(track, context);
      if (clips.length === 0) return;
      const frameCamera = track.depth !== undefined ? resolveFrameCamera2D(composition, context.frame, seed, context.conversion) : null;
      const dof = frameCamera?.dof;
      const dofBlur = dof && track.depth !== undefined
        ? Math.min(dof.maxBlur ?? 12, Math.abs(track.depth - (dof.focusDepth ?? 1)) * (dof.aperture ?? 4))
        : 0;
      const needsTrackLayer = trackMatte !== undefined || trackBlend !== "source-over" || dofBlur > 0.25;
      if (!needsTrackLayer) {
        await renderClipsOnTrack(destCtx, track, node.index, clips, false);
        return;
      }
      const trackEntry = context.session.acquireBoundedLayer(physW, physH, { dirty: fullRect });
      try {
        clearCanvas(trackEntry.ctx, physW, physH);
        trackEntry.ctx.setTransform(scale, 0, 0, scale, 0, 0);
        await renderClipsOnTrack(trackEntry.ctx, track, node.index, clips, true);
        const blurredTrackCanvas = dofBlur > 0.25
          ? applyEffects(
              trackEntry.canvas,
              { type: "adjustment", start: 0, duration: 1, effects: [{ name: "gaussian-blur", params: { radius: dofBlur } }] } as unknown as VisualClip,
              context,
            )
          : trackEntry.canvas;
        compositeLayers(
          destCtx,
          [{ canvas: blurredTrackCanvas, opacity: trackOpacity, blendMode: trackBlend, transform: createDefaultTransform(), matte: trackMatte, sourceRect: fullRect, destRect: { x: 0, y: 0, width, height } }],
          width,
          height,
          compositeClip ?? undefined,
          context.session,
        );
      } finally {
        context.session.releaseBoundedLayer(trackEntry);
      }
    } finally {
      visiting.delete(node.index);
    }
  };

  try {
    for (const root of graph.roots) {
      await renderNode(targetCtx, root, false, new Set<number>());
    }
  } finally {
    for (const entry of pooledMatteEntries) {
      context.session.releaseBoundedLayer(entry);
    }
  }
}

export { needsHierarchicalTrackPass };

export async function renderTrackHierarchy(
  targetCtx: SKRSContext2D,
  composition: Composition,
  context: RenderContext,
  seed: number,
  compositeClip: CompositeClipRect | null,
): Promise<void> {
  await renderTrackHierarchyWithDraw(targetCtx, composition, context, seed, compositeClip, drawClip);
}
