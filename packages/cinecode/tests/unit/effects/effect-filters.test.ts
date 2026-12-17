import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { Canvas } from "@napi-rs/canvas";
import {
  bloomEffect,
  boxBlurEffect,
  chromaKeyEffect,
  chromaticAberrationEffect,
  clearGrainCache,
  clearKernelPools,
  clearCanvasPool,
  clearVignetteCache,
  colorGradingEffect,
  createEffectInput,
  denoiseEffect,
  depthOfFieldEffect,
  filmBorderEffect,
  filmGrainEffect,
  filmScratchEffect,
  gaussianBlurEffect,
  allocCounts,
  glitchEffect,
  kenBurnsEffect,
  lightLeakEffect,
  neonGlowEffect,
  resetAllocCounts,
  rgbCurvesEffect,
  setEffectsEngine,
  sharpenEffect,
  vignetteEffect,
} from "../../../dist/esm/effects/index.js";
import { BUILTIN_EFFECT_PROCESSORS } from "../../../dist/esm/extensions/bootstrap.js";
import {
  clearFusedBufferCache,
  createEffectGraphOptimizer,
  type EffectBatchEntry,
} from "../../../dist/esm/renderer/postprocess.js";

function drawTestScene(ctx: ReturnType<Canvas["getContext"]>, w: number, h: number): void {
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, "#102030");
  grad.addColorStop(0.5, "#00d040");
  grad.addColorStop(1, "#e8f0ff");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(w * 0.2, h * 0.2, w * 0.15, h * 0.15);
  ctx.fillStyle = "#ff4080";
  ctx.beginPath();
  ctx.arc(w * 0.7, h * 0.5, Math.min(w, h) * 0.15, 0, Math.PI * 2);
  ctx.fill();
}

function computeSsim(a: Uint8ClampedArray, b: Uint8ClampedArray, w: number, h: number): number {
  const c1 = (0.01 * 255) ** 2;
  const c2 = (0.03 * 255) ** 2;
  let sum = 0;
  let count = 0;
  for (let y = 0; y <= h - 8; y += 8) {
    for (let x = 0; x <= w - 8; x += 8) {
      let muA = 0;
      let muB = 0;
      for (let dy = 0; dy < 8; dy += 1) {
        for (let dx = 0; dx < 8; dx += 1) {
          const i = ((y + dy) * w + (x + dx)) * 4;
          muA += 0.2126 * a[i]! + 0.7152 * a[i + 1]! + 0.0722 * a[i + 2]!;
          muB += 0.2126 * b[i]! + 0.7152 * b[i + 1]! + 0.0722 * b[i + 2]!;
        }
      }
      muA /= 64;
      muB /= 64;
      let varA = 0;
      let varB = 0;
      let cov = 0;
      for (let dy = 0; dy < 8; dy += 1) {
        for (let dx = 0; dx < 8; dx += 1) {
          const i = ((y + dy) * w + (x + dx)) * 4;
          const la = 0.2126 * a[i]! + 0.7152 * a[i + 1]! + 0.0722 * a[i + 2]! - muA;
          const lb = 0.2126 * b[i]! + 0.7152 * b[i + 1]! + 0.0722 * b[i + 2]! - muB;
          varA += la * la;
          varB += lb * lb;
          cov += la * lb;
        }
      }
      varA /= 63;
      varB /= 63;
      cov /= 63;
      sum += ((2 * muA * muB + c1) * (2 * cov + c2)) / ((muA * muA + muB * muB + c1) * (varA + varB + c2));
      count += 1;
    }
  }
  return sum / count;
}

describe("effect filters and hot path optimizations", () => {
  afterEach(() => {
    setEffectsEngine("v2");
    clearCanvasPool();
    clearKernelPools();
    clearVignetteCache();
    clearGrainCache();
    clearFusedBufferCache();
    resetAllocCounts();
  });

  it("EffectDefinition contract populates cost, native, and margin metadata", () => {
    const warpNames = new Set(["bulge", "swirl", "wave", "fisheye"]);
    for (const proc of BUILTIN_EFFECT_PROCESSORS) {
      if (warpNames.has(proc.name) || proc.name === "hue") continue;
      assert.ok(proc.cost === "light" || proc.cost === "medium" || proc.cost === "heavy", `${proc.name} missing cost`);
      assert.equal(typeof proc.native, "boolean", `${proc.name} missing native flag`);
    }
    assert.deepEqual(bloomEffect.margin?.({ blurRadius: 10 }), { top: 30, right: 30, bottom: 30, left: 30 });
    assert.deepEqual(gaussianBlurEffect.margin?.({ radius: 5 }), { top: 15, right: 15, bottom: 15, left: 15 });
  });

  it("allocates zero canvases or buffers per frame after warm-up", () => {
    setEffectsEngine("v2");
    const w = 320;
    const h = 180;
    const canvas = new Canvas(w, h);
    const ctx = canvas.getContext("2d");

    const cases: readonly [typeof vignetteEffect, Record<string, unknown>][] = [
      [vignetteEffect, { amount: 0.45, softness: 0.5 }],
      [filmGrainEffect, { intensity: 0.12, size: 1 }],
      [bloomEffect, { threshold: 0.75, intensity: 0.35, blurRadius: 12 }],
      [gaussianBlurEffect, { radius: 12 }],
      [boxBlurEffect, { radius: 4 }],
      [colorGradingEffect, { lift: { r: 10, g: 0, b: -5 }, masterSaturation: 1.1 }],
      [rgbCurvesEffect, { master: [0, 0, 0.5, 0.6, 1, 1] }],
      [chromaKeyEffect, { keyColor: "#00ff00", similarity: 0.3 }],
      [sharpenEffect, { amount: 0.8, radius: 1 }],
      [denoiseEffect, { spatialRadius: 1, mode: "median", strength: 0.5 }],
      [chromaticAberrationEffect, { intensity: 0.003 }],
      [glitchEffect, { intensity: 0.4, sliceCount: 8 }],
      [neonGlowEffect, { glowWidth: 4, glowIntensity: 0.8 }],
      [lightLeakEffect, { intensity: 0.5 }],
      [filmBorderEffect, { barWidth: 0.05 }],
      [filmScratchEffect, { aging: "medium" }],
      [depthOfFieldEffect, { aperture: 8, focusDistance: 0.5 }],
      [kenBurnsEffect, { preset: "zoom-in-center" }],
    ];

    for (const [proc, params] of cases) {
      drawTestScene(ctx, w, h);
      proc.apply(createEffectInput(canvas, ctx, 0.5, 42), params);
      resetAllocCounts();
      drawTestScene(ctx, w, h);
      proc.apply(createEffectInput(canvas, ctx, 0.5, 42), params);
      const allocs = allocCounts();
      assert.deepEqual(allocs, { canvas: 0, buffer: 0 }, `${proc.name} allocated per frame: ${JSON.stringify(allocs)}`);
    }
  });

  it("matches legacy visual parity (SSIM >= 0.98) for vignette variants, bloom, and blurs", () => {
    const w = 320;
    const h = 180;
    const cases: readonly [string, typeof vignetteEffect, Record<string, unknown>][] = [
      ["vignette-radial", vignetteEffect, { amount: 0.45, softness: 0.5 }],
      ["vignette-directional", vignetteEffect, { amount: 0.5, mode: "directional", direction: "top-bottom", spread: 0.5 }],
      ["vignette-asymmetric", vignetteEffect, { amount: 0.5, mode: "asymmetric", ellipseWidth: 0.8, ellipseHeight: 1.2 }],
      ["bloom", bloomEffect, { threshold: 0.75, intensity: 0.35, blurRadius: 12 }],
      ["gaussian-blur", gaussianBlurEffect, { radius: 12 }],
      ["box-blur", boxBlurEffect, { radius: 5 }],
    ];
    for (const [label, proc, params] of cases) {
      const cLegacy = new Canvas(w, h);
      const ctxLegacy = cLegacy.getContext("2d");
      drawTestScene(ctxLegacy, w, h);
      setEffectsEngine("legacy");
      proc.apply(createEffectInput(cLegacy, ctxLegacy, 0.5, 42), params);
      const ref = ctxLegacy.getImageData(0, 0, w, h).data;

      const cV2 = new Canvas(w, h);
      const ctxV2 = cV2.getContext("2d");
      drawTestScene(ctxV2, w, h);
      setEffectsEngine("v2");
      proc.apply(createEffectInput(cV2, ctxV2, 0.5, 42), params);
      const cur = ctxV2.getImageData(0, 0, w, h).data;

      const ssim = computeSsim(cur, ref, w, h);
      assert.ok(ssim >= 0.98, `${label} SSIM ${ssim.toFixed(4)} < 0.98`);
    }
  });

  it("matches legacy film-grain mean and variance within 5% on mid-grey", () => {
    const w = 256;
    const h = 256;
    function measure(mode: "legacy" | "v2", params: Record<string, unknown>) {
      setEffectsEngine(mode);
      const c = new Canvas(w, h);
      const ctx = c.getContext("2d");
      ctx.fillStyle = "rgb(128,128,128)";
      ctx.fillRect(0, 0, w, h);
      filmGrainEffect.apply(createEffectInput(c, ctx, 0.5, 42), params);
      const d = ctx.getImageData(0, 0, w, h).data;
      let sum = 0;
      let sumSq = 0;
      const n = w * h;
      for (let i = 0; i < d.length; i += 4) {
        sum += d[i]!;
        sumSq += d[i]! * d[i]!;
      }
      const mean = sum / n;
      const variance = sumSq / n - mean * mean;
      return { mean, variance };
    }
    for (const params of [{ intensity: 0.12, size: 1 }, { intensity: 0.15, size: 1, type: "monochrome" }]) {
      const leg = measure("legacy", params);
      const v2 = measure("v2", params);
      assert.ok(Math.abs(v2.mean - leg.mean) / leg.mean < 0.05, `mean drift: ${v2.mean} vs ${leg.mean}`);
      assert.ok(Math.abs(v2.variance - leg.variance) / leg.variance < 0.05, `var drift: ${v2.variance} vs ${leg.variance}`);
    }
  });

  it("EffectGraphOptimizer preserves priority order and tracks applied entries", () => {
    const canvas = new Canvas(64, 64);
    const ctx = canvas.getContext("2d");
    const input = createEffectInput(canvas, ctx, 0, 1);
    const order: string[] = [];
    const entries: EffectBatchEntry[] = [
      { name: "brightness", params: { amount: 0.1 }, priority: 0, apply: () => {} },
      { name: "contrast", params: { amount: 0.1 }, priority: 1, apply: () => {} },
      { name: "vignette", params: {}, priority: 2, apply: () => order.push("vignette") },
      { name: "saturation", params: { amount: 1.2 }, priority: 3, apply: () => {} },
    ];
    const applied = new Set<EffectBatchEntry>();
    const metrics = createEffectGraphOptimizer().execute(input, entries, (entry) => {
      applied.add(entry);
      order.push(entry.name);
    });
    assert.equal(applied.size, 4);
    assert.deepEqual(order, ["brightness", "contrast", "vignette", "vignette", "saturation"]);
    assert.equal(metrics.batches, 3);
  });
});
