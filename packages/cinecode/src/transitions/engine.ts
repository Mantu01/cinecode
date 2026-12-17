import { createError, ErrorCode } from "../errors/index.js";
import { Canvas } from "@napi-rs/canvas";
import type { SKRSContext2D } from "@napi-rs/canvas";

export interface TransitionContext {
  readonly progress: number;
  readonly from: Canvas;
  readonly to: Canvas;
  readonly width: number;
  readonly height: number;
  readonly seed: number;
}

export interface TransitionParamSpec {
  readonly default: unknown;
  readonly type: "number" | "string" | "boolean";
  readonly min?: number;
  readonly max?: number;
  readonly choices?: readonly string[];
  readonly description?: string;
}

export interface TransitionApplyContext extends TransitionContext {
  readonly ctx: SKRSContext2D;
  readonly params: Readonly<Record<string, unknown>>;
}

export interface TransitionProcessor {
  readonly name: string;
  readonly defaultDuration?: number;
  readonly params?: Readonly<Record<string, TransitionParamSpec>>;
  readonly apply: (ctx: SKRSContext2D, context: TransitionContext, params: Record<string, unknown>) => void;
}

export interface TransitionDefinition {
  readonly name: string;
  readonly duration?: number;
  readonly params?: Readonly<Record<string, TransitionParamSpec>>;
  readonly process?: (ctx: SKRSContext2D, context: TransitionContext, params: Record<string, unknown>) => void;
  readonly apply?: (context: TransitionApplyContext) => void;
}

export function resolveTransitionParams(
  specs: Readonly<Record<string, TransitionParamSpec>> | undefined,
  params: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [name, spec] of Object.entries(specs ?? {})) {
    result[name] = spec.default;
  }
  for (const [name, value] of Object.entries(params)) {
    const spec = specs?.[name];
    if (!spec) {
      result[name] = value;
      continue;
    }
    if (spec.type === "number" && typeof value !== "number") {
      throw createError(ErrorCode.CC1012, { reason: `Transition parameter "${name}" must be a number` });
    }
    if (spec.type === "string" && typeof value !== "string") {
      throw createError(ErrorCode.CC1012, { reason: `Transition parameter "${name}" must be a string` });
    }
    if (spec.type === "boolean" && typeof value !== "boolean") {
      throw createError(ErrorCode.CC1012, { reason: `Transition parameter "${name}" must be a boolean` });
    }
    if (spec.type === "number" && typeof value === "number") {
      if (spec.min !== undefined && value < spec.min) throw createError(ErrorCode.CC1012, { reason: `Transition parameter "${name}" must be >= ${spec.min}` });
      if (spec.max !== undefined && value > spec.max) throw createError(ErrorCode.CC1012, { reason: `Transition parameter "${name}" must be <= ${spec.max}` });
    }
    if (spec.choices && typeof value === "string" && !spec.choices.includes(value)) {
      throw createError(ErrorCode.CC1012, { reason: `Transition parameter "${name}" must be one of: ${spec.choices.join(", ")}` });
    }
    result[name] = value;
  }
  return result;
}

export function defineTransition(def: TransitionDefinition): TransitionProcessor {
  if (!def.process && !def.apply) {
    throw createError(ErrorCode.CC3008, { path: def.name, expected: "process() or apply()" });
  }
  return {
    name: def.name,
    defaultDuration: def.duration,
    params: def.params,
    apply: (ctx, context, params) => {
      const resolved = resolveTransitionParams(def.params, params);
      if (def.apply) {
        def.apply({ ...context, ctx, params: resolved });
        return;
      }
      def.process?.(ctx, context, resolved);
    },
  };
}

export function crossfade(ctx: SKRSContext2D, context: TransitionContext): void {
  ctx.save();
  ctx.globalAlpha = 1 - context.progress;
  ctx.drawImage(context.from, 0, 0);
  ctx.globalAlpha = context.progress;
  ctx.drawImage(context.to, 0, 0);
  ctx.restore();
}

export function createSoftMaskedCanvas(
  source: Canvas,
  width: number,
  height: number,
  paintMask: (maskCtx: SKRSContext2D) => void,
): Canvas {
  const masked = new Canvas(width, height);
  const maskedCtx = masked.getContext("2d");
  maskedCtx.drawImage(source, 0, 0, width, height);
  maskedCtx.globalCompositeOperation = "destination-in";
  paintMask(maskedCtx);
  maskedCtx.globalCompositeOperation = "source-over";
  return masked;
}

export function wipe(
  ctx: SKRSContext2D,
  context: TransitionContext,
  direction: "left" | "right" | "up" | "down" | "diagonal" = "left",
  softness = 0,
): void {
  const { progress, from, to, width, height } = context;
  const p = Math.max(0, Math.min(1, progress));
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
  const feather = Math.max(0, softness);
  if (feather > 0) {
    const masked = createSoftMaskedCanvas(to, width, height, (maskCtx) => {
      const span =
        direction === "diagonal"
          ? width + height
          : direction === "left" || direction === "right"
            ? width
            : height;
      const edge = p * (span + feather);
      let x0 = 0, y0 = 0, x1 = 0, y1 = 0;
      if (direction === "left") {
        x0 = edge - feather;
        x1 = edge;
      } else if (direction === "right") {
        x0 = width - edge + feather;
        x1 = width - edge;
      } else if (direction === "up") {
        y0 = edge - feather;
        y1 = edge;
      } else if (direction === "down") {
        y0 = height - edge + feather;
        y1 = height - edge;
      } else {
        const invSqrt2 = Math.SQRT1_2;
        x0 = (edge - feather) * invSqrt2;
        y0 = (edge - feather) * invSqrt2;
        x1 = edge * invSqrt2;
        y1 = edge * invSqrt2;
      }
      const grad = maskCtx.createLinearGradient(x0, y0, x1, y1);
      grad.addColorStop(0, "rgba(0,0,0,1)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      maskCtx.fillStyle = grad;
      maskCtx.fillRect(0, 0, width, height);
    });
    ctx.drawImage(masked, 0, 0);
    ctx.restore();
    return;
  }

  ctx.globalCompositeOperation = "source-over";
  ctx.beginPath();
  const edge = p * (direction === "diagonal" ? Math.max(width, height) : direction === "left" || direction === "right" ? width : height);
  if (direction === "left") {
    ctx.rect(0, 0, edge, height);
  } else if (direction === "right") {
    ctx.rect(width - edge, 0, edge, height);
  } else if (direction === "up") {
    ctx.rect(0, 0, width, edge);
  } else if (direction === "down") {
    ctx.rect(0, height - edge, width, edge);
  } else {
    ctx.moveTo(0, 0);
    ctx.lineTo(edge, 0);
    ctx.lineTo(0, edge);
    ctx.closePath();
  }
  ctx.clip();
  ctx.drawImage(to, 0, 0);
  ctx.restore();
}

export function push(
  ctx: SKRSContext2D,
  context: TransitionContext,
  direction: "left" | "right" | "up" | "down" = "left",
): void {
  const { progress, from, to, width, height } = context;
  const offset = progress * (direction === "left" || direction === "right" ? width : height);
  ctx.save();
  if (direction === "left") {
    ctx.drawImage(from, -offset, 0);
    ctx.drawImage(to, width - offset, 0);
  } else if (direction === "right") {
    ctx.drawImage(from, offset, 0);
    ctx.drawImage(to, -width + offset, 0);
  } else if (direction === "up") {
    ctx.drawImage(from, 0, -offset);
    ctx.drawImage(to, 0, height - offset);
  } else {
    ctx.drawImage(from, 0, offset);
    ctx.drawImage(to, 0, -height + offset);
  }
  ctx.restore();
}

export function slide(
  ctx: SKRSContext2D,
  context: TransitionContext,
  direction: "left" | "right" | "up" | "down" = "left",
): void {
  const { progress, from, to, width, height } = context;
  const offset = progress * (direction === "left" || direction === "right" ? width : height);
  ctx.save();
  ctx.drawImage(from, 0, 0);
  if (direction === "left") {
    ctx.drawImage(to, width - offset, 0);
  } else if (direction === "right") {
    ctx.drawImage(to, -width + offset, 0);
  } else if (direction === "up") {
    ctx.drawImage(to, 0, height - offset);
  } else {
    ctx.drawImage(to, 0, -height + offset);
  }
  ctx.restore();
}

export function iris(
  ctx: SKRSContext2D,
  context: TransitionContext,
  softness = 0,
): void {
  const { progress, from, to, width, height } = context;
  const p = Math.max(0, Math.min(1, progress));
  const maxRadius = Math.hypot(width, height) / 2;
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
  const feather = Math.max(0, softness);
  if (feather > 0) {
    const cx = width / 2;
    const cy = height / 2;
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
  const radius = p * maxRadius;
  ctx.globalCompositeOperation = "source-over";
  ctx.beginPath();
  ctx.arc(width / 2, height / 2, radius, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(to, 0, 0);
  ctx.restore();
}

export const BUILTIN_TRANSITIONS: TransitionProcessor[] = [
  defineTransition({
    name: "crossfade",
    params: {},
    process: crossfade,
  }),
  defineTransition({
    name: "wipe",
    params: { direction: { default: "left", type: "string" }, softness: { default: 0, type: "number" } },
    process: (ctx, context, params) => wipe(ctx, context, params.direction as "left" | "right" | "up" | "down" | "diagonal", params.softness as number),
  }),
  defineTransition({
    name: "push",
    params: { direction: { default: "left", type: "string" } },
    process: (ctx, context, params) => push(ctx, context, params.direction as "left" | "right" | "up" | "down"),
  }),
  defineTransition({
    name: "slide",
    params: { direction: { default: "left", type: "string" } },
    process: (ctx, context, params) => slide(ctx, context, params.direction as "left" | "right" | "up" | "down"),
  }),
  defineTransition({
    name: "iris",
    params: { softness: { default: 0, type: "number" } },
    process: (ctx, context, params) => iris(ctx, context, params.softness as number),
  }),
];