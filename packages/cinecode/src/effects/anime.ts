import { noise1d } from "../core/random/prng.js";
import { parseColor } from "../renderer/color/parse.js";
import { ZERO_MARGIN, uniformMargin } from "../renderer/bounds/types.js";
import type { EffectProcessor } from "./engine.js";
import { defineEffect, getData, getTempCanvas, putData, type EffectInput } from "./engine.js";
import {
  kernelDirectionalBlur,
  kernelInvert,
  kernelOutline,
  kernelPosterize,
  kernelRadialBlur,
  kernelThreshold,
} from "./anime-kernels.js";

function colorRgb(hexOrCss: string | undefined, fallback: readonly [number, number, number]): readonly [number, number, number] {
  if (!hexOrCss) return fallback;
  const c = parseColor(hexOrCss);
  return [c.r, c.g, c.b];
}

export const radialBlurEffect: EffectProcessor = defineEffect({
  name: "radial-blur",
  cost: "heavy",
  native: false,
  params: {
    cx: { default: 0.5, type: "number" },
    cy: { default: 0.5, type: "number" },
    strength: { default: 0.35, type: "number" },
    samples: { default: 10, type: "number" },
    mode: { default: "zoom", type: "string" },
  },
  margin: (params) => uniformMargin(Math.ceil(Math.abs((params.strength as number | undefined) ?? 0.35) * 48) + 2),
  process: (input, params) => {
    const data = getData(input);
    kernelRadialBlur(
      data,
      input.width,
      input.height,
      (params.cx as number | undefined) ?? 0.5,
      (params.cy as number | undefined) ?? 0.5,
      (params.strength as number | undefined) ?? 0.35,
      (params.samples as number | undefined) ?? 10,
      params.mode === "spin" ? "spin" : "zoom",
    );
    putData(input, data);
  },
});

export const directionalBlurEffect: EffectProcessor = defineEffect({
  name: "directional-blur",
  cost: "medium",
  native: false,
  params: {
    angleDeg: { default: 0, type: "number" },
    distancePx: { default: 12, type: "number" },
    samples: { default: 9, type: "number" },
  },
  margin: (params) => {
    const rad = (((params.angleDeg as number | undefined) ?? 0) * Math.PI) / 180;
    const dist = Math.abs((params.distancePx as number | undefined) ?? 12);
    const rx = Math.ceil(Math.abs(Math.cos(rad) * dist * 0.5)) + 2;
    const ry = Math.ceil(Math.abs(Math.sin(rad) * dist * 0.5)) + 2;
    return { left: rx, right: rx, top: ry, bottom: ry };
  },
  process: (input, params) => {
    const data = getData(input);
    kernelDirectionalBlur(
      data,
      input.width,
      input.height,
      (params.angleDeg as number | undefined) ?? 0,
      (params.distancePx as number | undefined) ?? 12,
      (params.samples as number | undefined) ?? 9,
    );
    putData(input, data);
  },
});

export const invertEffect: EffectProcessor = defineEffect({
  name: "invert",
  cost: "light",
  native: false,
  params: { strength: { default: 1, type: "number" } },
  margin: () => ZERO_MARGIN,
  process: (input, params) => {
    const data = getData(input);
    kernelInvert(data, (params.strength as number | undefined) ?? 1);
    putData(input, data);
  },
});

export const thresholdEffect: EffectProcessor = defineEffect({
  name: "threshold",
  cost: "light",
  native: false,
  params: {
    cutoff: { default: 128, type: "number" },
    darkColor: { default: "#000000", type: "color" },
    lightColor: { default: "#ffffff", type: "color" },
    strength: { default: 1, type: "number" },
  },
  margin: () => ZERO_MARGIN,
  process: (input, params) => {
    const data = getData(input);
    kernelThreshold(
      data,
      (params.cutoff as number | undefined) ?? 128,
      colorRgb(params.darkColor as string | undefined, [0, 0, 0]),
      colorRgb(params.lightColor as string | undefined, [255, 255, 255]),
      (params.strength as number | undefined) ?? 1,
    );
    putData(input, data);
  },
});

export const posterizeEffect: EffectProcessor = defineEffect({
  name: "posterize",
  cost: "light",
  native: false,
  params: {
    levels: { default: 4, type: "number" },
    strength: { default: 1, type: "number" },
    inkThreshold: { default: 0, type: "number" },
    inkColor: { default: "#111111", type: "color" },
  },
  margin: () => ZERO_MARGIN,
  process: (input, params) => {
    const data = getData(input);
    kernelPosterize(
      data,
      (params.levels as number | undefined) ?? 4,
      (params.strength as number | undefined) ?? 1,
      (params.inkThreshold as number | undefined) ?? 0,
      colorRgb(params.inkColor as string | undefined, [17, 17, 17]),
    );
    putData(input, data);
  },
});

export const outlineEffect: EffectProcessor = defineEffect({
  name: "outline",
  cost: "medium",
  native: false,
  params: {
    thickness: { default: 3, type: "number" },
    color: { default: "#000000", type: "color" },
    alphaThreshold: { default: 32, type: "number" },
  },
  margin: (params) => uniformMargin(Math.ceil(Math.max(0, (params.thickness as number | undefined) ?? 3)) + 2),
  process: (input, params) => {
    const data = getData(input);
    kernelOutline(
      data,
      input.width,
      input.height,
      (params.thickness as number | undefined) ?? 3,
      colorRgb(params.color as string | undefined, [0, 0, 0]),
      (params.alphaThreshold as number | undefined) ?? 32,
    );
    putData(input, data);
  },
});

function runCameraShake(input: EffectInput, params: Record<string, unknown>): void {
  const trauma = Math.max(0, Math.min(1, (params.trauma as number | undefined) ?? 0.5));
  if (trauma === 0) return;
  const maxOffset = (params.maxOffset as number | undefined) ?? 16;
  const maxRotation = (params.maxRotation as number | undefined) ?? 2.5;
  const freq = (params.frequency as number | undefined) ?? 12;
  const seed = Math.max(0, Math.floor((params.seed as number | undefined) ?? input.seed ?? 1)) >>> 0;
  const sq = trauma * trauma;
  const t = input.time * freq;
  const dx = (noise1d((seed + 13) >>> 0, t) * 2 - 1) * maxOffset * sq;
  const dy = (noise1d((seed + 29) >>> 0, t) * 2 - 1) * maxOffset * sq;
  const rotRad = (((noise1d((seed + 43) >>> 0, t) * 2 - 1) * maxRotation * sq) * Math.PI) / 180;

  const snap = getTempCanvas(input.width, input.height, "anime-shake", input.session);
  const snapCtx = snap.getContext("2d");
  snapCtx.clearRect(0, 0, input.width, input.height);
  snapCtx.drawImage(input.canvas, 0, 0);

  input.ctx.save();
  input.ctx.clearRect(0, 0, input.width, input.height);
  input.ctx.translate(input.width * 0.5 + dx, input.height * 0.5 + dy);
  if (rotRad !== 0) input.ctx.rotate(rotRad);
  input.ctx.translate(-input.width * 0.5, -input.height * 0.5);
  input.ctx.drawImage(snap, 0, 0);
  input.ctx.restore();
}

export const cameraShakeEffect: EffectProcessor = defineEffect({
  name: "camera-shake",
  cost: "light",
  native: true,
  params: {
    trauma: { default: 0.5, type: "number" },
    maxOffset: { default: 16, type: "number" },
    maxRotation: { default: 2.5, type: "number" },
    frequency: { default: 12, type: "number" },
    seed: { default: 1, type: "number" },
  },
  margin: (params) => {
    const off = Math.ceil(Math.abs((params.maxOffset as number | undefined) ?? 16));
    const rot = Math.ceil(Math.abs((params.maxRotation as number | undefined) ?? 2.5) * 2);
    return uniformMargin(off + rot + 2);
  },
  process: runCameraShake,
});

export const ANIME_EFFECTS: readonly EffectProcessor[] = [
  radialBlurEffect,
  directionalBlurEffect,
  invertEffect,
  thresholdEffect,
  posterizeEffect,
  outlineEffect,
  cameraShakeEffect,
];
