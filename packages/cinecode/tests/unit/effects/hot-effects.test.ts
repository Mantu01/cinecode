import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Canvas } from "@napi-rs/canvas";
import {
  bloomEffect,
  boxBlurEffect,
  clearFilmGrainCache,
  clearTempCanvasPool,
  clearVignetteCache,
  createEffectInput,
  filmGrainEffect,
  gaussianBlurEffect,
  getEffectAllocationCounts,
  resetEffectAllocationCounts,
  setEffectsEngine,
  vignetteEffect,
} from "../../../dist/esm/effects/index.js";
import { clearFusedBufferCache, createEffectGraphOptimizer } from "../../../dist/esm/renderer/postprocess/batch.js";

function drawTestScene(ctx: ReturnType<Canvas["getContext"]>, w: number, h: number): void {
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, "#102030");
  grad.addColorStop(0.5, "#808080");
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
  let windows = 0;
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
      windows += 1;
    }
  }
  return sum / windows;
}

function renderWithMode(
  mode: "v2" | "legacy",
  w: number,
  h: number,
  apply: (input: ReturnType<typeof createEffectInput>) => void,
): Uint8ClampedArray {
  setEffectsEngine(mode);
  const canvas = new Canvas(w, h);
  const ctx = canvas.getContext("2d");
  drawTestScene(ctx, w, h);
  apply(createEffectInput(canvas, ctx, 0.5, 42));
  return ctx.getImageData(0, 0, w, h).data;
}

describe("hot effects", () => {
  afterEach(() => {
    setEffectsEngine("v2");
    clearTempCanvasPool();
    clearVignetteCache();
    clearFilmGrainCache();
    clearFusedBufferCache();
    resetEffectAllocationCounts();
  });

  it("declares cost, native, and margin metadata on hot effects", () => {
    assert.equal(vignetteEffect.cost, "light");
    assert.equal(vignetteEffect.native, true);
    assert.equal(filmGrainEffect.cost, "light");
    assert.equal(filmGrainEffect.native, true);
    assert.equal(bloomEffect.cost, "medium");
    assert.equal(bloomEffect.native, true);
    assert.deepEqual(bloomEffect.margin?.({ blurRadius: 10 }), { top: 30, right: 30, bottom: 30, left: 30 });
    assert.equal(gaussianBlurEffect.cost, "medium");
    assert.equal(gaussianBlurEffect.native, true);
    assert.deepEqual(gaussianBlurEffect.margin?.({ radius: 5 }), { top: 15, right: 15, bottom: 15, left: 15 });
    assert.equal(boxBlurEffect.cost, "medium");
    assert.equal(boxBlurEffect.native, true);
  });

  it("allocates zero canvases or buffers per frame after warm-up", () => {
    const w = 640;
    const h = 360;
    const canvas = new Canvas(w, h);
    const ctx = canvas.getContext("2d");
    const cases: Array<[typeof vignetteEffect, Record<string, unknown>]> = [
      [vignetteEffect, { amount: 0.45, softness: 0.5 }],
      [filmGrainEffect, { intensity: 0.12, size: 1 }],
      [bloomEffect, { threshold: 0.75, intensity: 0.35, blurRadius: 18 }],
      [gaussianBlurEffect, { radius: 20 }],
      [boxBlurEffect, { radius: 5 }],
    ];

    for (const [processor, params] of cases) {
      drawTestScene(ctx, w, h);
      processor.apply(createEffectInput(canvas, ctx, 0.5, 42), params);
      resetEffectAllocationCounts();
      for (let frame = 1; frame <= 3; frame += 1) {
        drawTestScene(ctx, w, h);
        processor.apply(createEffectInput(canvas, ctx, frame / 30, 42), params);
      }
      const counts = getEffectAllocationCounts();
      assert.equal(counts.canvas, 0, `${processor.name} allocated ${counts.canvas} canvas(es)`);
      assert.equal(counts.buffer, 0, `${processor.name} allocated ${counts.buffer} buffer(s)`);
    }
  });

  it("matches legacy visual parity (SSIM >= 0.98) for vignette, bloom, and blurs", () => {
    const w = 320;
    const h = 180;
    const cases: Array<[string, typeof vignetteEffect, Record<string, unknown>]> = [
      ["vignette-radial", vignetteEffect, { amount: 0.45, softness: 0.5 }],
      ["vignette-directional", vignetteEffect, { amount: 0.5, mode: "directional", direction: "top-bottom", spread: 0.5 }],
      ["vignette-asymmetric", vignetteEffect, { amount: 0.5, mode: "asymmetric", ellipseWidth: 0.8, ellipseHeight: 1.2 }],
      ["bloom", bloomEffect, { threshold: 0.75, intensity: 0.35, blurRadius: 18 }],
      ["gaussian-blur", gaussianBlurEffect, { radius: 16 }],
      ["box-blur", boxBlurEffect, { radius: 5 }],
    ];

    for (const [label, processor, params] of cases) {
      const legacy = renderWithMode("legacy", w, h, (input) => processor.apply(input, params));
      const v2 = renderWithMode("v2", w, h, (input) => processor.apply(input, params));
      const ssim = computeSsim(v2, legacy, w, h);
      assert.ok(ssim >= 0.98, `${label} SSIM ${ssim.toFixed(4)} < 0.98`);
    }
  });

  it("matches legacy film-grain mean and variance within 5% on mid-grey", () => {
    const measure = (mode: "legacy" | "v2") => {
      setEffectsEngine(mode);
      const canvas = new Canvas(256, 256);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "rgb(128,128,128)";
      ctx.fillRect(0, 0, 256, 256);
      filmGrainEffect.apply(createEffectInput(canvas, ctx, 0.5, 42), { intensity: 0.15, size: 1, type: "monochrome" });
      const d = ctx.getImageData(0, 0, 256, 256).data;
      const n = 256 * 256;
      let sum = 0;
      let sumSq = 0;
      for (let i = 0; i < d.length; i += 4) {
        sum += d[i]!;
        sumSq += d[i]! * d[i]!;
      }
      const mean = sum / n;
      const variance = sumSq / n - mean * mean;
      return { mean, variance };
    };

    const leg = measure("legacy");
    const v2 = measure("v2");
    assert.ok(Math.abs(v2.mean - leg.mean) / leg.mean < 0.05, `mean drift: v2=${v2.mean} legacy=${leg.mean}`);
    assert.ok(Math.abs(v2.variance - leg.variance) / leg.variance < 0.05, `variance drift: v2=${v2.variance} legacy=${leg.variance}`);
  });

  it("preserves priority order around spatial effects in EffectGraphOptimizer", () => {
    const order: string[] = [];
    const canvas = new Canvas(64, 64);
    const ctx = canvas.getContext("2d");
    const input = createEffectInput(canvas, ctx, 0, 1);
    const optimizer = createEffectGraphOptimizer();
    const metrics = optimizer.execute(
      input,
      [
        { name: "brightness", priority: 1, params: { amount: 0.1 }, apply: () => {} },
        { name: "vignette", priority: 2, params: {}, apply: () => order.push("vignette") },
        { name: "contrast", priority: 3, params: { amount: 0.1 }, apply: () => {} },
      ],
      (entry) => order.push(`done:${entry.name}`),
    );
    assert.equal(metrics.batches, 3);
    assert.deepEqual(order, ["done:brightness", "vignette", "done:vignette", "done:contrast"]);
  });
});
