import type { SKRSContext2D } from "@napi-rs/canvas";
import type { Composition } from "../core/types/index.js";
import type { CompositeClipRect } from "./composite/engine.js";
import { drawClip } from "./clip-dispatch.js";
import type { RenderContext } from "./engine-types.js";
import { renderTrackHierarchyWithDraw } from "./track-hierarchy-engine.js";
import { needsHierarchicalTrackPass } from "./track-tree.js";

export { needsHierarchicalTrackPass };

/** Renders hierarchical folders, track mattes, solo/visible states, and folder-scoped adjustments. */
export async function renderTrackHierarchy(
  targetCtx: SKRSContext2D,
  composition: Composition,
  context: RenderContext,
  seed: number,
  compositeClip: CompositeClipRect | null,
): Promise<void> {
  await renderTrackHierarchyWithDraw(targetCtx, composition, context, seed, compositeClip, drawClip);
}
