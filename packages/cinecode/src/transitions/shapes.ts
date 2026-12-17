import type { SKRSContext2D } from "@napi-rs/canvas";
import { clamp01 } from "../shared/math.js";
import { createSoftMaskedCanvas, defineTransition, type TransitionContext, type TransitionProcessor } from "./engine.js";

export type DiagonalDirection =
  | "top-left-to-bottom-right"
  | "top-right-to-bottom-left"
  | "bottom-left-to-top-right"
  | "bottom-right-to-top-left";

export type IrisShape = "circle" | "rect";

export interface IrisOptions {
  readonly shape?: IrisShape;
  readonly centerX?: number;
  readonly centerY?: number;
  readonly softness?: number;
}

export function diagonalWipe(
  ctx: SKRSContext2D,
  context: TransitionContext,
  direction: DiagonalDirection = "top-left-to-bottom-right",
): void {
  const { progress, from, to, width, height } = context;
  const edge = Math.max(1, (width + height) * progress);

  ctx.save();
  ctx.drawImage(from, 0, 0);
  ctx.save();
  ctx.beginPath();
  switch (direction) {
    case "top-left-to-bottom-right":
      ctx.moveTo(0, 0);
      ctx.lineTo(edge, 0);
      ctx.lineTo(0, edge);
      break;
    case "top-right-to-bottom-left":
      ctx.moveTo(width, 0);
      ctx.lineTo(width - edge, 0);
      ctx.lineTo(width, edge);
      break;
    case "bottom-left-to-top-right":
      ctx.moveTo(0, height);
      ctx.lineTo(edge, height);
      ctx.lineTo(0, height - edge);
      break;
    case "bottom-right-to-top-left":
      ctx.moveTo(width, height);
      ctx.lineTo(width - edge, height);
      ctx.lineTo(width, height - edge);
      break;
  }
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(to, 0, 0);
  ctx.restore();
  ctx.restore();
}

export function curveWipe(ctx: SKRSContext2D, context: TransitionContext, curveAmount = 0.5): void {
  const { progress, from, to, width, height } = context;
  const p = clamp01(progress);
  const bulge = width * Math.max(-1, Math.min(1, curveAmount)) * 0.4;
  const startEdge = -Math.max(0, bulge);
  const endEdge = width + Math.max(0, -bulge);
  const edge = startEdge + (endEdge - startEdge) * p;
  const leftBound = -Math.abs(bulge) - 2;

  ctx.save();
  ctx.drawImage(from, 0, 0);
  if (p > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(edge, -height);
    ctx.quadraticCurveTo(edge + bulge, height / 2, edge, height * 2);
    ctx.lineTo(leftBound, height * 2);
    ctx.lineTo(leftBound, -height);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(to, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

export const diagonalWipeTransition: TransitionProcessor = defineTransition({
  name: "wipe-diagonal",
  params: { direction: { default: "top-left-to-bottom-right", type: "string" } },
  process: (ctx, context, params) =>
    diagonalWipe(ctx, context, (params.direction as DiagonalDirection) ?? "top-left-to-bottom-right"),
});

export const curveWipeTransition: TransitionProcessor = defineTransition({
  name: "wipe-curve",
  params: { curveAmount: { default: 0.5, type: "number" } },
  process: (ctx, context, params) => curveWipe(ctx, context, params.curveAmount as number),
});

function aperturePath(
  ctx: SKRSContext2D,
  width: number,
  height: number,
  openness: number,
  options: IrisOptions,
): void {
  const cx = options.centerX ?? width / 2;
  const cy = options.centerY ?? height / 2;
  const amount = clamp01(openness);
  ctx.beginPath();
  if (options.shape === "rect") {
    const rectWidth = width * amount;
    const rectHeight = height * amount;
    ctx.rect(cx - rectWidth / 2, cy - rectHeight / 2, rectWidth, rectHeight);
    return;
  }
  const maxRadius = Math.hypot(Math.max(cx, width - cx), Math.max(cy, height - cy));
  ctx.arc(cx, cy, amount * maxRadius, 0, Math.PI * 2);
}

export function irisOpen(ctx: SKRSContext2D, context: TransitionContext, options: IrisOptions = {}): void {
  const { progress, from, to, width, height } = context;
  const p = clamp01(progress);
  ctx.save();
  ctx.drawImage(p <= 0 ? from : to, 0, 0);
  if (p <= 0) {
    ctx.restore();
    return;
  }
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, width, height);
  const feather = Math.max(0, options.softness ?? 0);
  if (feather > 0 && options.shape !== "rect") {
    const cx = options.centerX ?? width / 2;
    const cy = options.centerY ?? height / 2;
    const maxRadius = Math.hypot(Math.max(cx, width - cx), Math.max(cy, height - cy));
    const outerRadius = Math.max(0.001, p * (maxRadius + feather));
    const innerRadius = Math.max(0, outerRadius - feather);
    const masked = createSoftMaskedCanvas(to, width, height, (maskCtx) => {
      const grad = maskCtx.createRadialGradient(cx, cy, innerRadius, cx, cy, outerRadius);
      grad.addColorStop(0, "rgba(0,0,0,1)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      maskCtx.fillStyle = grad;
      maskCtx.fillRect(0, 0, width, height);
    });
    ctx.drawImage(masked, 0, 0);
    ctx.restore();
    return;
  }
  ctx.save();
  aperturePath(ctx, width, height, p, options);
  ctx.clip();
  ctx.drawImage(to, 0, 0);
  ctx.restore();
  ctx.restore();
}

export function irisClose(ctx: SKRSContext2D, context: TransitionContext, options: IrisOptions = {}): void {
  const { progress, from, to, width, height } = context;
  const p = clamp01(progress);
  ctx.save();
  ctx.drawImage(to, 0, 0);
  const openness = 1 - p;
  if (openness > 0) {
    ctx.save();
    aperturePath(ctx, width, height, openness, options);
    ctx.clip();
    ctx.drawImage(from, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

function makeIrisProcessor(name: string, fn: typeof irisOpen): TransitionProcessor {
  return defineTransition({
    name,
    params: {
      shape: { default: "circle", type: "string" },
      softness: { default: 0, type: "number" },
    },
    process: (ctx, context, params) =>
      fn(ctx, context, {
        shape: (params.shape as IrisShape) ?? "circle",
        softness: params.softness as number,
        centerX: params.centerX as number | undefined,
        centerY: params.centerY as number | undefined,
      }),
  });
}

export const irisOpenTransition: TransitionProcessor = makeIrisProcessor("iris-open", irisOpen);
export const irisCloseTransition: TransitionProcessor = makeIrisProcessor("iris-close", irisClose);
