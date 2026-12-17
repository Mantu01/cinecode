import { Canvas, type SKRSContext2D } from "@napi-rs/canvas";
import { clamp01 } from "../shared/math.js";
import { defineTransition, type TransitionContext, type TransitionProcessor } from "./engine.js";

export type ZoomDirection = "in" | "out";
export type SpinDirection = "clockwise" | "counterclockwise";

export interface DissolveOptions {
  readonly mask?: Canvas;
  readonly invert?: boolean;
  readonly softness?: number;
}

export function fadeToColor(ctx: SKRSContext2D, context: TransitionContext, color = "#000000"): void {
  const { progress, from, to, width, height } = context;
  ctx.save();
  ctx.drawImage(progress < 0.5 ? from : to, 0, 0);
  const alpha = progress < 0.5 ? progress * 2 : (1 - progress) * 2;
  if (alpha > 0) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.restore();
}

export function fadeToBlack(ctx: SKRSContext2D, context: TransitionContext): void {
  fadeToColor(ctx, context, "#000000");
}

export function fadeToWhite(ctx: SKRSContext2D, context: TransitionContext): void {
  fadeToColor(ctx, context, "#ffffff");
}

function numParam(obj: Record<string, unknown> | undefined, key: string, fallback: number): number {
  const val = obj?.[key];
  return typeof val === "number" && Number.isFinite(val) ? val : fallback;
}

function fadeWithMotion(ctx: SKRSContext2D, context: TransitionContext, params: Record<string, unknown>): void {
  const { progress, from, to, width, height } = context;
  const fromSpec = (params.from as Record<string, unknown> | undefined) ?? {};
  const toSpec = (params.to as Record<string, unknown> | undefined) ?? {};
  const delaySec = typeof params.delay === "number" ? params.delay : 0;
  const overSec = typeof params.over === "number" ? params.over : 0.5;
  const delayFrac = delaySec > 0 ? Math.min(0.95, delaySec / Math.max(0.01, delaySec + overSec)) : 0;
  const t = progress <= delayFrac ? 0 : Math.min(1, (progress - delayFrac) / Math.max(0.001, 1 - delayFrac));

  const opacity = numParam(fromSpec, "opacity", 1) + (numParam(toSpec, "opacity", 1) - numParam(fromSpec, "opacity", 1)) * t;
  const dx = numParam(fromSpec, "x", 0) + (numParam(toSpec, "x", 0) - numParam(fromSpec, "x", 0)) * t;
  const dy = numParam(fromSpec, "y", 0) + (numParam(toSpec, "y", 0) - numParam(fromSpec, "y", 0)) * t;
  const scale = numParam(fromSpec, "scale", 1) + (numParam(toSpec, "scale", 1) - numParam(fromSpec, "scale", 1)) * t;
  const rotDeg = numParam(fromSpec, "rotation", 0) + (numParam(toSpec, "rotation", 0) - numParam(fromSpec, "rotation", 0)) * t;

  ctx.save();
  ctx.drawImage(from, 0, 0);
  ctx.globalAlpha = clamp01(opacity);
  ctx.translate(width / 2 + dx, height / 2 + dy);
  if (rotDeg !== 0) ctx.rotate((rotDeg * Math.PI) / 180);
  if (scale !== 1) ctx.scale(scale, scale);
  ctx.translate(-width / 2, -height / 2);
  ctx.drawImage(to, 0, 0);
  ctx.restore();
}

export const fadeTransition: TransitionProcessor = defineTransition({
  name: "fade",
  params: { color: { default: "#000000", type: "string" } },
  process: (ctx, context, params) => {
    if ("from" in params || "to" in params || "delay" in params) {
      fadeWithMotion(ctx, context, params);
      return;
    }
    fadeToColor(ctx, context, (params.color as string) ?? "#000000");
  },
});

export const fadeToWhiteTransition: TransitionProcessor = defineTransition({
  name: "fade-white",
  params: {},
  process: (ctx, context) => fadeToWhite(ctx, context),
});

export function zoomTransition(
  ctx: SKRSContext2D,
  context: TransitionContext,
  direction: ZoomDirection = "out",
  speed = 1,
): void {
  const { progress, from, to, width, height } = context;
  const amount = Math.max(0, speed);
  const fromScale = Math.max(0.01, direction === "out" ? 1 + progress * amount : 1 - progress * amount * 0.5);
  const toScale = Math.max(0.01, direction === "out" ? 1 - progress * amount * 0.5 : 1 + (1 - progress) * amount);

  ctx.save();
  ctx.globalAlpha = 1 - progress;
  ctx.translate(width / 2, height / 2);
  ctx.scale(fromScale, fromScale);
  ctx.drawImage(from, -width / 2, -height / 2, width, height);
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = progress;
  ctx.translate(width / 2, height / 2);
  ctx.scale(toScale, toScale);
  ctx.drawImage(to, -width / 2, -height / 2, width, height);
  ctx.restore();
}

export const zoomTransitionProcessor: TransitionProcessor = defineTransition({
  name: "zoom",
  params: {
    direction: { default: "out", type: "string" },
    speed: { default: 1, type: "number" },
  },
  process: (ctx, context, params) =>
    zoomTransition(ctx, context, (params.direction as ZoomDirection) ?? "out", params.speed as number),
});

export function spinTransition(
  ctx: SKRSContext2D,
  context: TransitionContext,
  durationScale = 1,
  direction: SpinDirection = "clockwise",
): void {
  const { progress, from, to, width, height } = context;
  const sign = direction === "clockwise" ? 1 : -1;
  const degrees = 360 * Math.max(0, durationScale);

  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.rotate(sign * progress * degrees * (Math.PI / 180));
  ctx.scale(1 - progress * 0.35, 1 - progress * 0.35);
  ctx.globalAlpha = 1 - progress;
  ctx.drawImage(from, -width / 2, -height / 2, width, height);
  ctx.restore();

  const radius = Math.hypot(width, height) * 0.5 * Math.min(1, progress * 1.15);
  ctx.save();
  ctx.beginPath();
  ctx.arc(width / 2, height / 2, radius, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(width / 2, height / 2);
  ctx.rotate(-sign * (1 - progress) * degrees * (Math.PI / 180));
  ctx.scale(0.4 + progress * 0.6, 0.4 + progress * 0.6);
  ctx.globalAlpha = Math.min(1, progress * 1.6);
  ctx.drawImage(to, -width / 2, -height / 2, width, height);
  ctx.restore();
}

export const spinTransitionProcessor: TransitionProcessor = defineTransition({
  name: "spin",
  params: {
    durationScale: { default: 1, type: "number" },
    direction: { default: "clockwise", type: "string" },
  },
  process: (ctx, context, params) =>
    spinTransition(ctx, context, params.durationScale as number, (params.direction as SpinDirection) ?? "clockwise"),
});

function buildLuminanceMask(source: Canvas, width: number, height: number): Canvas {
  const mask = new Canvas(width, height);
  const maskCtx = mask.getContext("2d");
  maskCtx.drawImage(source, 0, 0, width, height);
  const image = maskCtx.getImageData(0, 0, width, height);
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    const luminance = data[i]! * 0.299 + data[i + 1]! * 0.587 + data[i + 2]! * 0.114;
    data[i] = luminance;
    data[i + 1] = luminance;
    data[i + 2] = luminance;
    data[i + 3] = 255;
  }
  maskCtx.putImageData(image, 0, 0);
  return mask;
}

export function dissolveByImage(ctx: SKRSContext2D, context: TransitionContext, options: DissolveOptions = {}): void {
  const { progress, from, to, width, height } = context;
  const p = clamp01(progress);
  ctx.save();
  ctx.drawImage(from, 0, 0);
  if (p <= 0) {
    ctx.restore();
    return;
  }
  if (p >= 1) {
    ctx.drawImage(to, 0, 0);
    ctx.restore();
    return;
  }

  const base = options.mask ?? buildLuminanceMask(from, width, height);
  const softness = clamp01(options.softness ?? 0);
  const invert = options.invert === true;

  const maskCanvas = new Canvas(width, height);
  const maskCtx = maskCanvas.getContext("2d");
  maskCtx.drawImage(base, 0, 0, width, height);
  const image = maskCtx.getImageData(0, 0, width, height);
  const data = image.data;

  for (let i = 0; i < data.length; i += 4) {
    const rawLum = options.mask ? (data[i + 3] ?? 255) / 255 : (data[i] ?? 0) / 255;
    const threshold = invert ? 1 - rawLum : rawLum;
    const alpha = softness > 0
      ? clamp01((p * (1 + softness) - threshold) / softness)
      : (p >= threshold ? p : p * rawLum);
    data[i] = 255;
    data[i + 1] = 255;
    data[i + 2] = 255;
    data[i + 3] = Math.round(clamp01(alpha) * 255);
  }
  maskCtx.putImageData(image, 0, 0);

  const masked = new Canvas(width, height);
  const maskedCtx = masked.getContext("2d");
  maskedCtx.drawImage(to, 0, 0, width, height);
  maskedCtx.globalCompositeOperation = "destination-in";
  maskedCtx.drawImage(maskCanvas, 0, 0, width, height);

  ctx.drawImage(masked, 0, 0);
  ctx.restore();
}

export const dissolveTransition: TransitionProcessor = defineTransition({
  name: "dissolve",
  params: {
    source: { default: "luminance", type: "string" },
    invert: { default: false, type: "boolean" },
    softness: { default: 0, type: "number" },
  },
  process: (ctx, context, params) => {
    dissolveByImage(ctx, context, { invert: params.invert as boolean, softness: params.softness as number });
  },
});
