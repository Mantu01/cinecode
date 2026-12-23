import { ImageData, type Canvas, type SKRSContext2D } from "@napi-rs/canvas";
import type { MotionBlurSetting, VisualClip } from "../core/types/index.js";
import { resolveClipKeyframes } from "../core/keyframes/engine.js";
import { frameToSeconds } from "../core/time/index.js";
import { drawClip } from "./clip-dispatch.js";
import { applyEffects, evaluateClipVisual, isEffectActive } from "./clip-effects.js";
import { compositeLayers, createCanvas, createContext, type CompositeClipRect } from "./composite/engine.js";
import { intersectBounds, measureClipBounds, measureClipCorners, unionBounds, type Bounds } from "./bounds/index.js";
import type { RenderContext } from "./engine-types.js";
import type { PlannedClip } from "./plan.js";
import { activeRuntime } from "./runtime.js";
import { createDefaultTransform } from "./shapes/index.js";
import { resolveBlendMode } from "./shapes-render.js";
import { resolveMaskAndMatte } from "./clip-matte.js";
import { isClipStatic, padBounds1px } from "./static-cache.js";
import { applyMatrixToContext, type Matrix2D } from "./transform-matrix.js";

export interface ResolvedMotionBlur {
  readonly enabled: boolean;
  readonly shutter: number;
  readonly samples: "auto" | number;
  readonly maxSamples: number;
  readonly phase: "centered" | "forward";
}

export function resolveMotionBlur(
  setting: MotionBlurSetting | undefined,
  isPreview = false,
): ResolvedMotionBlur {
  if (isPreview || !setting || setting === "off") {
    return { enabled: false, shutter: 180, samples: "auto", maxSamples: 16, phase: "centered" };
  }
  if (setting === "auto") {
    return { enabled: true, shutter: 180, samples: "auto", maxSamples: 16, phase: "centered" };
  }
  const shutter = setting.shutter ?? 180;
  return {
    enabled: shutter > 0,
    shutter,
    samples: setting.samples ?? "auto",
    maxSamples: setting.maxSamples ?? 16,
    phase: setting.phase ?? "centered",
  };
}

export function hasMotionBlur(
  clip: VisualClip,
  resolved: ResolvedMotionBlur,
  isPreview = false,
): boolean {
  if (isPreview) return false;
  if (clip.motionBlur === false) return false;
  if (clip.motionBlur === true) return resolved.shutter > 0;
  return resolved.enabled;
}

export function shutterWindow(
  frame: number,
  resolved: ResolvedMotionBlur,
): { readonly tStart: number; readonly tEnd: number } {
  const exposure = resolved.shutter / 360;
  if (resolved.phase === "forward") {
    return { tStart: frame, tEnd: frame + exposure };
  }
  const half = exposure / 2;
  return { tStart: frame - half, tEnd: frame + half };
}

export function computeSampleTimes(
  frame: number,
  samples: number,
  resolved: ResolvedMotionBlur,
): readonly number[] {
  if (samples <= 1) return [frame];
  const { tStart, tEnd } = shutterWindow(frame, resolved);
  const span = tEnd - tStart;
  const times: number[] = new Array(samples);
  for (let i = 0; i < samples; i++) {
    times[i] = tStart + (i / (samples - 1)) * span;
  }
  return times;
}

export function estimateCornerDisplacement(
  rawClip: VisualClip,
  tStart: number,
  tEnd: number,
  context: RenderContext,
  extraMatrix?: Matrix2D,
): number | null {
  const base = {
    width: context.width,
    height: context.height,
    session: context.session,
    composition: context.composition,
    ...(extraMatrix !== undefined ? { extraMatrix } : {}),
  };
  const startCorners = measureClipCorners(rawClip, {
    ...base,
    frame: tStart,
    time: frameToSeconds(tStart, context.conversion),
  });
  const endCorners = measureClipCorners(rawClip, {
    ...base,
    frame: tEnd,
    time: frameToSeconds(tEnd, context.conversion),
  });
  if (!startCorners || !endCorners || startCorners.length !== endCorners.length) return null;
  let maxDist = 0;
  for (let i = 0; i < startCorners.length; i++) {
    const dx = endCorners[i]!.x - startCorners[i]!.x;
    const dy = endCorners[i]!.y - startCorners[i]!.y;
    const dist = Math.hypot(dx, dy);
    if (dist > maxDist) maxDist = dist;
  }
  return maxDist;
}

export function computeMotionBlurSamples(
  rawClip: VisualClip,
  context: RenderContext,
  extraMatrix?: Matrix2D,
): number {
  const resolved = resolveMotionBlur(context.motionBlur, context.previewMode === true);
  if (!hasMotionBlur(rawClip, resolved, context.previewMode === true)) return 1;
  if (resolved.shutter <= 0) return 1;
  if (isClipStatic(rawClip, context) && !extraMatrix) return 1;

  const { tStart, tEnd } = shutterWindow(context.frame, resolved);
  const d = estimateCornerDisplacement(rawClip, tStart, tEnd, context, extraMatrix);
  if (resolved.samples === "auto") {
    if (d === null) return 1;
    return Math.min(resolved.maxSamples, Math.max(1, Math.ceil(d)));
  }
  // Note: procedural canvas clips can animate internally with zero transform displacement
  if (d === 0 && rawClip.type !== "canvas") return 1;
  return Math.min(resolved.maxSamples, Math.max(1, resolved.samples));
}

function splitClipEffects(
  clip: VisualClip,
  context: RenderContext,
): { readonly perSample: VisualClip; readonly postLinear: VisualClip | null } {
  const effects = clip.effects;
  if (!effects || effects.length === 0) return { perSample: clip, postLinear: null };
  const runtime = context.runtime ?? activeRuntime();
  const sampleEffects: NonNullable<VisualClip["effects"]>[number][] = [];
  const linearEffects: NonNullable<VisualClip["effects"]>[number][] = [];
  for (const ref of effects) {
    if (!isEffectActive(ref, context)) continue;
    const proc = runtime.resolveEffect(ref.name);
    if (proc?.linear) linearEffects.push(ref);
    else sampleEffects.push(ref);
  }
  if (linearEffects.length === 0) return { perSample: clip, postLinear: null };
  return {
    perSample: { ...clip, effects: sampleEffects },
    postLinear: { ...clip, effects: linearEffects },
  };
}

export async function renderMotionBlurLayer(options: {
  readonly rawClip: VisualClip;
  readonly sampleCount: number;
  readonly trackOpacity: number;
  readonly context: RenderContext;
  readonly seed: number;
  readonly canBound: boolean;
  readonly targetCanvas?: Canvas;
  readonly extraMatrix?: Matrix2D;
  readonly ancestorMatrix?: Matrix2D;
}): Promise<{
  readonly canvas: Canvas;
  readonly bounds: Bounds;
  readonly opacity: number;
} | null> {
  const { rawClip, sampleCount, trackOpacity, context, seed, canBound, targetCanvas, extraMatrix, ancestorMatrix } = options;
  const resolved = resolveMotionBlur(context.motionBlur, context.previewMode === true);
  const effectiveResolved: ResolvedMotionBlur =
    rawClip.motionBlur === true && !resolved.enabled
      ? { ...resolved, enabled: true }
      : resolved;
  const times = computeSampleTimes(context.frame, sampleCount, effectiveResolved);
  const { width, height, fps } = context.composition;
  const scale = context.resolutionScale ?? 1;

  const sampleClips = times.map((t) => resolveClipKeyframes(rawClip, t, fps));
  let layerBounds: Bounds = { x: 0, y: 0, width, height };
  if (canBound) {
    const boxes: Bounds[] = [];
    let allBounded = true;
    for (let i = 0; i < times.length; i++) {
      const t = times[i]!;
      const b = measureClipBounds(rawClip, {
        width,
        height,
        frame: t,
        time: frameToSeconds(t, context.conversion),
        session: context.session,
        composition: context.composition,
        ...(extraMatrix !== undefined ? { extraMatrix } : {}),
      });
      if (!b) {
        allBounded = false;
        break;
      }
      if (b.width > 0 && b.height > 0) boxes.push(b);
    }
    if (allBounded) {
      const union = unionBounds(boxes);
      if (!union) return null;
      layerBounds = padBounds1px(union, width, height);
    }
  }

  const physW = Math.max(1, Math.round(layerBounds.width * scale));
  const physH = Math.max(1, Math.round(layerBounds.height * scale));
  const pixelCount = physW * physH;
  // Note: premultiplied RGB sums avoid dark fringing at motion-blur tails; Uint16 tracks alpha sums (N <= 256)
  const sumRgb = new Uint32Array(pixelCount * 3);
  const sumAlpha = new Uint16Array(pixelCount);

  const firstOpacity = (sampleClips[0]?.opacity ?? 1) * trackOpacity;
  const opacityVaries = sampleClips.some(
    (c) => Math.abs((c.opacity ?? 1) * trackOpacity - firstOpacity) > 1e-6,
  );

  const sampleEntry = context.session.acquireBoundedLayer(physW, physH, {
    dirty: { x: 0, y: 0, width: physW, height: physH },
  });
  const sampleCanvas = sampleEntry.canvas;
  const sampleCtx = sampleEntry.ctx;

  try {
    for (let i = 0; i < times.length; i++) {
      const t = times[i]!;
      const sClip = sampleClips[i]!;
      const { perSample } = splitClipEffects(sClip, context);
      const sampleContext: RenderContext = {
        ...context,
        frame: t,
        time: frameToSeconds(t, context.conversion),
      };

      sampleCtx.setTransform(1, 0, 0, 1, 0, 0);
      sampleCtx.clearRect(0, 0, physW, physH);
      if (perSample.type === "adjustment" && targetCanvas) {
        sampleCtx.drawImage(
          targetCanvas,
          Math.floor(layerBounds.x * scale),
          Math.floor(layerBounds.y * scale),
          physW,
          physH,
          0,
          0,
          physW,
          physH,
        );
      } else {
        sampleCtx.save();
        if (scale !== 1) sampleCtx.scale(scale, scale);
        sampleCtx.translate(-layerBounds.x, -layerBounds.y);
        if (ancestorMatrix) applyMatrixToContext(sampleCtx, ancestorMatrix);
        await drawClip(sampleCtx, perSample, sampleContext, seed, "layer");
        sampleCtx.restore();
      }

      const effected = applyEffects(sampleCanvas, perSample, sampleContext, undefined, undefined, {
        width: physW,
        height: physH,
      });
      const eCtx = createContext(effected);
      const data = eCtx.getImageData(0, 0, physW, physH).data;
      const wOpacity = opacityVaries ? Math.max(0, Math.min(1, (sClip.opacity ?? 1) * trackOpacity)) : 1;

      for (let p = 0; p < pixelCount; p++) {
        const idx = p * 4;
        const a = opacityVaries ? Math.round(data[idx + 3]! * wOpacity) : data[idx + 3]!;
        if (a === 0) continue;
        sumAlpha[p] = sumAlpha[p]! + a;
        const rIdx = p * 3;
        sumRgb[rIdx] = sumRgb[rIdx]! + data[idx]! * a;
        sumRgb[rIdx + 1] = sumRgb[rIdx + 1]! + data[idx + 1]! * a;
        sumRgb[rIdx + 2] = sumRgb[rIdx + 2]! + data[idx + 2]! * a;
      }
    }
  } finally {
    context.session.releaseBoundedLayer(sampleEntry);
  }

  const outBytes = new Uint8ClampedArray(pixelCount * 4);
  for (let p = 0; p < pixelCount; p++) {
    const totalA = sumAlpha[p]!;
    if (totalA === 0) continue;
    const outA = Math.min(255, Math.round(totalA / sampleCount));
    if (outA === 0) continue;
    const idx = p * 4;
    const rIdx = p * 3;
    outBytes[idx] = Math.min(255, Math.round(sumRgb[rIdx]! / totalA));
    outBytes[idx + 1] = Math.min(255, Math.round(sumRgb[rIdx + 1]! / totalA));
    outBytes[idx + 2] = Math.min(255, Math.round(sumRgb[rIdx + 2]! / totalA));
    outBytes[idx + 3] = outA;
  }

  const outCanvas = createCanvas(physW, physH);
  const outCtx = createContext(outCanvas);
  outCtx.putImageData(new ImageData(outBytes, physW, physH), 0, 0);

  const { postLinear } = splitClipEffects(sampleClips[0]!, context);
  const finalCanvas = postLinear ? applyEffects(outCanvas, postLinear, context) : outCanvas;
  return {
    canvas: finalCanvas,
    bounds: layerBounds,
    opacity: opacityVaries ? 1 : firstOpacity,
  };
}

export async function renderMotionBlurLayerClip(
  targetCtx: SKRSContext2D,
  item: PlannedClip,
  context: RenderContext,
  seed: number,
  underlying: Canvas | null,
  compositeClip: CompositeClipRect | null,
  canBound: boolean,
): Promise<Canvas | null> {
  const { width, height } = context.composition;
  const trackOpacity = typeof item.track?.opacity === "number" ? item.track.opacity : 1;
  const mb = await renderMotionBlurLayer({
    rawClip: item.rawClip,
    sampleCount: item.motionBlurSamples,
    trackOpacity,
    context,
    seed,
    canBound,
    targetCanvas: targetCtx.canvas,
    extraMatrix: item.cameraMatrix,
    ancestorMatrix: item.ancestorMatrix,
  });
  if (!mb) return null;
  const blendMode = resolveBlendMode(item.activeClip.blend ?? item.track?.blend);
  const finalCanvas = canBound
    ? mb.canvas
    : evaluateClipVisual({ clipCanvas: mb.canvas, clip: item.activeClip, context, underlying });
  const layerClip = compositeClip ? intersectBounds(mb.bounds, compositeClip) : mb.bounds;
  if (!layerClip || layerClip.width <= 0 || layerClip.height <= 0) return null;
  const { mask, matte } = await resolveMaskAndMatte(item.activeClip, context, seed, width, height, drawClip);
  compositeLayers(
    targetCtx,
    [{
      canvas: finalCanvas,
      opacity: mb.opacity,
      blendMode,
      transform: createDefaultTransform(),
      mask,
      matte,
      sourceRect: { x: 0, y: 0, width: finalCanvas.width, height: finalCanvas.height },
      destRect: mb.bounds,
    }],
    width,
    height,
    layerClip,
    context.session,
  );
  return canBound ? null : finalCanvas;
}
