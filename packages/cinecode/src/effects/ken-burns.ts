import type { EffectInput, EffectProcessor } from "./engine.js";
import { defineEffect, getTempCanvas } from "./engine.js";
import { uniformMargin } from "../renderer/bounds/margins.js";
import { cubicBezier } from "../core/easing/curve.js";

export type KenBurnsInterpolation = "bilinear" | "bicubic";

export interface KenBurnsState {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

export interface KenBurnsParams {
  readonly start?: KenBurnsState;
  readonly end?: KenBurnsState;
  readonly easing?: readonly [number, number, number, number] | "linear" | "ease-in" | "ease-out" | "ease-in-out";
  readonly preset?: string;
  readonly interpolation?: KenBurnsInterpolation;
  readonly progress?: number;
  readonly durationSeconds?: number;
}

export interface ResolvedKenBurns {
  readonly start: KenBurnsState;
  readonly end: KenBurnsState;
  readonly easing: readonly [number, number, number, number];
}

export const KEN_BURNS_PRESETS: Readonly<Record<string, { readonly start: KenBurnsState; readonly end: KenBurnsState }>> = {
  "zoom-in-center": {
    start: { x: 0.5, y: 0.5, zoom: 1 },
    end: { x: 0.5, y: 0.5, zoom: 1.8 },
  },
  "zoom-out-center": {
    start: { x: 0.5, y: 0.5, zoom: 1.8 },
    end: { x: 0.5, y: 0.5, zoom: 1 },
  },
  "pan-left-to-right": {
    start: { x: 0.15, y: 0.5, zoom: 1.25 },
    end: { x: 0.85, y: 0.5, zoom: 1.25 },
  },
  "pan-right-to-left": {
    start: { x: 0.85, y: 0.5, zoom: 1.25 },
    end: { x: 0.15, y: 0.5, zoom: 1.25 },
  },
  "drift-up": {
    start: { x: 0.5, y: 0.7, zoom: 1.2 },
    end: { x: 0.5, y: 0.3, zoom: 1.45 },
  },
  "diagonal-zoom": {
    start: { x: 0.2, y: 0.2, zoom: 1 },
    end: { x: 0.8, y: 0.8, zoom: 2 },
  },
};

const EASING_PRESETS: Readonly<Record<string, readonly [number, number, number, number]>> = {
  linear: [0, 0, 1, 1],
  "ease-in": [0.42, 0, 1, 1],
  "ease-out": [0, 0, 0.58, 1],
  "ease-in-out": [0.42, 0, 0.58, 1],
};

export function resolveKenBurns(params: KenBurnsParams = {}): ResolvedKenBurns {
  const preset = params.preset ? KEN_BURNS_PRESETS[params.preset] : undefined;
  const easing = params.easing === undefined
    ? EASING_PRESETS["ease-in-out"]!
    : typeof params.easing === "string"
      ? EASING_PRESETS[params.easing] ?? EASING_PRESETS["ease-in-out"]!
      : params.easing;
  return {
    start: params.start ?? preset?.start ?? { x: 0.5, y: 0.5, zoom: 1 },
    end: params.end ?? preset?.end ?? { x: 0.5, y: 0.5, zoom: 1.4 },
    easing,
  };
}

export function evaluateKenBurns(params: KenBurnsParams, progress: number): KenBurnsState & { readonly eased: number } {
  const resolved = resolveKenBurns(params);
  const curve = cubicBezier(resolved.easing[0], resolved.easing[1], resolved.easing[2], resolved.easing[3]);
  const eased = curve(Math.max(0, Math.min(1, progress)));
  return {
    eased,
    x: resolved.start.x + (resolved.end.x - resolved.start.x) * eased,
    y: resolved.start.y + (resolved.end.y - resolved.start.y) * eased,
    zoom: resolved.start.zoom + (resolved.end.zoom - resolved.start.zoom) * eased,
  };
}

export interface KenBurnsViewport {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly zoom: number;
}

export function kenBurnsViewport(
  state: KenBurnsState,
  sourceWidth: number,
  sourceHeight: number,
  outputAspect = sourceWidth / sourceHeight,
): KenBurnsViewport {
  const zoom = Math.max(1, state.zoom);
  const baseWidth = sourceWidth;
  const baseHeight = sourceHeight;
  const aspect = Math.max(0.0001, outputAspect);
  let cropWidth = baseWidth / zoom;
  let cropHeight = cropWidth / aspect;
  if (cropHeight > baseHeight) {
    cropHeight = baseHeight / zoom;
    cropWidth = cropHeight * aspect;
  }
  const focusX = Math.max(0, Math.min(1, state.x));
  const focusY = Math.max(0, Math.min(1, state.y));
  const centeredX = (focusX - 0.5) * (baseWidth - cropWidth);
  const centeredY = (focusY - 0.5) * (baseHeight - cropHeight);
  return {
    left: Math.max(0, Math.min(baseWidth - cropWidth, baseWidth / 2 + centeredX - cropWidth / 2)),
    top: Math.max(0, Math.min(baseHeight - cropHeight, baseHeight / 2 + centeredY - cropHeight / 2)),
    width: cropWidth,
    height: cropHeight,
    zoom,
  };
}

export function applyKenBurns(input: EffectInput, params: KenBurnsParams = {}): void {
  if (input.width <= 0 || input.height <= 0) return;
  const progress = params.progress ?? (params.durationSeconds && params.durationSeconds > 0 ? input.time / params.durationSeconds : input.time);
  const state = evaluateKenBurns(params, Math.max(0, Math.min(1, progress)));
  const viewport = kenBurnsViewport(state, input.width, input.height);

  const tmp = getTempCanvas(input.width, input.height, "ken-burns", input.session);
  const tmpCtx = tmp.getContext("2d");
  tmpCtx.clearRect(0, 0, input.width, input.height);
  tmpCtx.drawImage(input.canvas, 0, 0);

  input.ctx.save();
  input.ctx.imageSmoothingEnabled = true;
  input.ctx.imageSmoothingQuality = params.interpolation === "bilinear" ? "medium" : "high";
  input.ctx.globalCompositeOperation = "copy";
  input.ctx.drawImage(
    tmp,
    viewport.left,
    viewport.top,
    viewport.width,
    viewport.height,
    0,
    0,
    input.width,
    input.height,
  );
  input.ctx.restore();
}

export const kenBurnsEffect: EffectProcessor = defineEffect({
  name: "ken-burns",
  cost: "light",
  native: true,
  margin: () => uniformMargin(0),
  params: {
    preset: { default: "zoom-in-center", type: "string" },
    interpolation: { default: "bicubic", type: "string" },
  },
  process: (input, params) => {
    applyKenBurns(input, {
      preset: params.preset as string | undefined,
      start: params.start as KenBurnsState | undefined,
      end: params.end as KenBurnsState | undefined,
      interpolation: params.interpolation as KenBurnsInterpolation | undefined,
      easing: params.easing as KenBurnsParams["easing"],
      progress: params.progress as number | undefined,
      durationSeconds: (params.durationSeconds ?? params.duration) as number | undefined,
    });
  },
});

