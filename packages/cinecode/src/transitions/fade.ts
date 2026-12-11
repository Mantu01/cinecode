import type { SKRSContext2D } from "@napi-rs/canvas";
import { defineTransition, type TransitionContext, type TransitionProcessor } from "./engine.js";

export function fadeToColor(
  ctx: SKRSContext2D,
  context: TransitionContext,
  color = "#000000",
): void {
  const { progress, from, to, width, height } = context;
  ctx.save();
  if (progress < 0.5) {
    ctx.drawImage(from, 0, 0);
  } else {
    ctx.drawImage(to, 0, 0);
  }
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
  ctx.globalAlpha = Math.max(0, Math.min(1, opacity));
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

