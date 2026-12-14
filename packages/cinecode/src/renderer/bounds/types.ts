import type { Composition } from "../../core/types/index.js";
import type { ComponentRegistry } from "../../core/define/component-registry.js";
import type { Matrix2D } from "../transform-matrix.js";
import type { RenderSession } from "../session.js";

/** Device-space box in composition pixels, after every clip transform. */
export interface Bounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** `null` means the box is unknown and callers must use the full frame. */
export type BoundsResult = Bounds | null;

/** Extra space a draw can touch outside its nominal box. */
export interface Margin {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface BoundsContext {
  readonly width: number;
  readonly height: number;
  readonly frame?: number;
  readonly time?: number;
  readonly session?: RenderSession;
  readonly composition?: Composition;
  readonly extraMatrix?: Matrix2D;
  readonly componentRegistry?: ComponentRegistry;
}

/**
 * Untransformed content box plus the anchor size the draw path uses.
 * `bounds` may start outside `0..anchorWidth` when content overflows its box.
 */
export interface ContentBox {
  readonly bounds: Bounds;
  readonly anchorWidth: number;
  readonly anchorHeight: number;
  /** Size of the rect the draw path receives; differs from the anchor for lines. */
  readonly drawWidth: number;
  readonly drawHeight: number;
  readonly margin: Margin;
}
