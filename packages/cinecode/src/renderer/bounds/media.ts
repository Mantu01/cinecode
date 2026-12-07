import type { ChromaKeyClip, ImageClip, SvgClip, VideoClip } from "../../core/types/index.js";
import { getFallbackSession } from "../session.js";
import { ZERO_MARGIN } from "./margins.js";
import type { Bounds, BoundsContext, ContentBox } from "./types.js";

interface Size {
  readonly width: number;
  readonly height: number;
}

function drawSize(clip: { width?: number; height?: number }, context: BoundsContext): Size {
  if (clip.width !== undefined && clip.height !== undefined) {
    return { width: clip.width, height: clip.height };
  }
  return { width: context.width, height: context.height };
}

function contentBox(bounds: Bounds, anchor: Size): ContentBox {
  return {
    bounds,
    anchorWidth: anchor.width,
    anchorHeight: anchor.height,
    drawWidth: anchor.width,
    drawHeight: anchor.height,
    margin: ZERO_MARGIN,
  };
}

/** Mirrors the draw path's fit math so cover overflow is included. */
function fitRect(
  bounds: Size,
  source: Size,
  fit: string,
): { dx: number; dy: number; dw: number; dh: number } {
  if (fit === "contain") {
    const scale = Math.min(bounds.width / source.width, bounds.height / source.height);
    const dw = source.width * scale;
    const dh = source.height * scale;
    return { dx: (bounds.width - dw) / 2, dy: (bounds.height - dh) / 2, dw, dh };
  }
  if (fit === "cover") {
    const scale = Math.max(bounds.width / source.width, bounds.height / source.height);
    const dw = source.width * scale;
    const dh = source.height * scale;
    return { dx: (bounds.width - dw) / 2, dy: (bounds.height - dh) / 2, dw, dh };
  }
  if (fit === "none") {
    const dw = source.width;
    const dh = source.height;
    return { dx: (bounds.width - dw) / 2, dy: (bounds.height - dh) / 2, dw, dh };
  }
  return { dx: 0, dy: 0, dw: bounds.width, dh: bounds.height };
}

export function measureImageClip(
  clip: ImageClip,
  context: BoundsContext,
): ContentBox | null {
  const session = context.session ?? getFallbackSession();
  const natural = session.imageCache.get(clip.src);
  if (!natural) return null;
  const anchor = drawSize(clip, context);
  const source = {
    width: clip.crop?.width ?? natural.width,
    height: clip.crop?.height ?? natural.height,
  };
  if (source.width <= 0 || source.height <= 0) return null;
  const rect = fitRect(anchor, source, clip.fit ?? "cover");
  if (clip.flipped) {
    rect.dx = anchor.width - (rect.dx + rect.dw);
  }
  // Note: rounded corners follow the fitted image rect, not the clip box
  return contentBox({ x: rect.dx, y: rect.dy, width: rect.dw, height: rect.dh }, anchor);
}

/** Video natural size is async metadata; without it the box is unknown. */
export function measureVideoClip(
  _clip: VideoClip,
  _context: BoundsContext,
): ContentBox | null {
  return null;
}

export function measureSvgClip(clip: SvgClip, context: BoundsContext): ContentBox {
  const anchor = drawSize(clip, context);
  return contentBox({ x: 0, y: 0, ...anchor }, anchor);
}

/** Chroma-key drawing is clipped to its box, so the box is exact regardless of fit. */
export function measureChromaKeyClip(
  clip: ChromaKeyClip,
  context: BoundsContext,
): ContentBox {
  const anchor = drawSize(clip, context);
  return contentBox({ x: 0, y: 0, ...anchor }, anchor);
}
