import type { Canvas, SKRSContext2D } from "@napi-rs/canvas";
import type { AnyTrack, VisualClip } from "../core/types/index.js";
import { clipTransform, intersectBounds, pixelAlignedBounds, transformBox } from "./bounds/transform.js";
import { ZERO_MARGIN } from "./bounds/margins.js";
import { clearCanvas, compositeLayers, createCanvas, createContext, type CompositeClipRect } from "./composite/engine.js";
import { createDefaultTransform } from "./shapes/index.js";
import { resolveBlendMode } from "./shapes-render.js";
import { applyEffects, evaluateClipVisual } from "./clip-effects.js";
import { resolveMaskAndMatte, type DrawClipFn } from "./clip-matte.js";
import type { RenderContext } from "./engine-types.js";

export interface AdjustmentRenderOptions {
  readonly targetCtx: SKRSContext2D;
  readonly captureCanvas: Canvas;
  readonly clip: VisualClip;
  readonly track?: AnyTrack;
  readonly opacity: number;
  readonly context: RenderContext;
  readonly seed: number;
  readonly drawClipFn: DrawClipFn;
  readonly compositeClip?: CompositeClipRect | null;
  readonly logicalWidth?: number;
  readonly logicalHeight?: number;
  readonly captureOffsetX?: number;
  readonly captureOffsetY?: number;
  readonly targetOffsetX?: number;
  readonly targetOffsetY?: number;
  readonly resolutionScale?: number;
}

function resolveAdjustmentRect(
  clip: VisualClip,
  logicalWidth: number,
  logicalHeight: number,
): CompositeClipRect | null {
  const raw = clip as VisualClip & { width?: number; height?: number; x?: number; y?: number };
  const w = Math.max(0, raw.width ?? logicalWidth);
  const h = Math.max(0, raw.height ?? logicalHeight);
  const localBox = {
    bounds: { x: raw.x ?? 0, y: raw.y ?? 0, width: w, height: h },
    anchorWidth: w,
    anchorHeight: h,
    drawWidth: w,
    drawHeight: h,
    margin: ZERO_MARGIN,
  };
  const transformed = transformBox(localBox, clipTransform(clip));
  const clamped = intersectBounds(transformed, { x: 0, y: 0, width: logicalWidth, height: logicalHeight });
  if (!clamped || clamped.width <= 0 || clamped.height <= 0) return null;
  const aligned = pixelAlignedBounds(clamped, logicalWidth, logicalHeight);
  return aligned.width > 0 && aligned.height > 0 ? aligned : null;
}

function captureCanvasRegion(
  source: Canvas,
  srcX: number,
  srcY: number,
  physW: number,
  physH: number,
): Canvas {
  const dest = createCanvas(physW, physH);
  const destCtx = createContext(dest);
  clearCanvas(destCtx, physW, physH);

  const sx0 = Math.max(0, srcX);
  const sy0 = Math.max(0, srcY);
  const sx1 = Math.min(source.width, srcX + physW);
  const sy1 = Math.min(source.height, srcY + physH);
  const copyW = sx1 - sx0;
  const copyH = sy1 - sy0;
  if (copyW > 0 && copyH > 0) {
    destCtx.drawImage(source, sx0, sy0, copyW, copyH, sx0 - srcX, sy0 - srcY, copyW, copyH);
  }
  return dest;
}

/** Captures target pixels inside an adjustment clip region, runs its effects, and composites back. */
export async function renderAdjustmentClipLayer(options: AdjustmentRenderOptions): Promise<Canvas | null> {
  const { targetCtx, captureCanvas, clip, track, opacity, context, seed, drawClipFn, compositeClip } = options;
  const logicalW = Math.max(1, Math.round(options.logicalWidth ?? context.composition.width));
  const logicalH = Math.max(1, Math.round(options.logicalHeight ?? context.composition.height));
  const scale = options.resolutionScale ?? context.resolutionScale ?? 1;

  const adjRect = resolveAdjustmentRect(clip, logicalW, logicalH);
  if (!adjRect) return null;

  const layerClip = compositeClip ? intersectBounds(adjRect, compositeClip) : adjRect;
  if (!layerClip || layerClip.width <= 0 || layerClip.height <= 0) return null;

  const physW = Math.max(1, Math.round(adjRect.width * scale));
  const physH = Math.max(1, Math.round(adjRect.height * scale));
  const capOffsetX = options.captureOffsetX ?? 0;
  const capOffsetY = options.captureOffsetY ?? 0;
  const srcX = Math.floor((adjRect.x - capOffsetX) * scale);
  const srcY = Math.floor((adjRect.y - capOffsetY) * scale);

  // Note: exact physW x physH buffer prevents pool size-class padding from distorting spatial effects
  const captured = captureCanvasRegion(captureCanvas, srcX, srcY, physW, physH);
  const withEffects = applyEffects(captured, clip, context);
  const finalCanvas = evaluateClipVisual({ clipCanvas: withEffects, clip, context, underlying: null });
  const blendMode = resolveBlendMode(clip.blend ?? track?.blendMode ?? track?.blend);
  const { mask, matte } = await resolveMaskAndMatte(clip, context, seed, logicalW, logicalH, drawClipFn);

  const targetOffsetX = options.targetOffsetX ?? 0;
  const targetOffsetY = options.targetOffsetY ?? 0;
  if (targetOffsetX !== 0 || targetOffsetY !== 0) {
    targetCtx.save();
    targetCtx.translate(-targetOffsetX, -targetOffsetY);
  }
  compositeLayers(
    targetCtx,
    [
      {
        canvas: finalCanvas,
        opacity,
        blendMode,
        transform: createDefaultTransform(),
        mask,
        matte,
        sourceRect: { x: 0, y: 0, width: finalCanvas.width, height: finalCanvas.height },
        destRect: adjRect,
      },
    ],
    logicalW,
    logicalH,
    layerClip,
    context.session,
  );
  if (targetOffsetX !== 0 || targetOffsetY !== 0) {
    targetCtx.restore();
  }
  return finalCanvas;
}
