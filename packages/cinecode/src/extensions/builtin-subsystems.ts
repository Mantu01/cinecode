import { defineEffect, type EffectInput, type EffectProcessor } from "../effects/engine.js";
import { createTypographyEffect } from "../effects/typography/index.js";
import { generateTexture } from "../effects/procedural-textures/index.js";
import {
  drawCodeEditor,
  drawTerminal,
  renderBrowserChrome,
  renderMobileFrame,
} from "../effects/ui-overlays/index.js";

function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export const typographyEffect: EffectProcessor = defineEffect({
  name: "typography",
  cost: "medium",
  native: false,
  params: {
    preset: { default: "typewriter", type: "string" },
    text: { default: "", type: "string" },
    font: { default: "48px sans-serif", type: "string" },
    fillStyle: { default: "#ffffff", type: "color" },
  },
  process: (input: EffectInput, params: Record<string, unknown>) => {
    const preset = String(params.preset ?? "typewriter");
    const text = String(params.text ?? "");
    if (!text) return;
    const anim = createTypographyEffect(preset, params);
    anim.draw({
      ctx: input.ctx,
      text,
      timeSeconds: num(params.time, input.time),
      x: num(params.x, Math.round(input.width * 0.1)),
      y: num(params.y, Math.round(input.height * 0.5)),
      font: typeof params.font === "string" ? params.font : "48px sans-serif",
      fillStyle: typeof params.fillStyle === "string" ? params.fillStyle : "#ffffff",
    });
  },
});

export const proceduralTextureEffect: EffectProcessor = defineEffect({
  name: "procedural-texture",
  cost: "heavy",
  native: false,
  params: {
    texture: { default: "marble", type: "string" },
    opacity: { default: 1, type: "number" },
  },
  process: (input: EffectInput, params: Record<string, unknown>) => {
    const kind = String(params.texture ?? params.type ?? "marble");
    const texCanvas = generateTexture(kind, Math.max(1, input.width), Math.max(1, input.height), {
      seed: input.seed,
      ...params,
    });
    const ctx = input.ctx;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, num(params.opacity, 1)));
    if (typeof params.blend === "string") {
      ctx.globalCompositeOperation = params.blend as GlobalCompositeOperation;
    }
    ctx.drawImage(texCanvas, 0, 0, input.width, input.height);
    ctx.restore();
  },
});

export const uiOverlayEffect: EffectProcessor = defineEffect({
  name: "ui-overlay",
  cost: "medium",
  native: false,
  params: {
    preset: { default: "browser-chrome", type: "string" },
  },
  process: (input: EffectInput, params: Record<string, unknown>) => {
    const preset = String(params.preset ?? "browser-chrome");
    const ctx = input.ctx;
    if (preset === "browser-chrome") {
      const wrapped = renderBrowserChrome(input.canvas, params);
      ctx.save();
      ctx.clearRect(0, 0, input.width, input.height);
      ctx.drawImage(wrapped, 0, 0, input.width, input.height);
      ctx.restore();
      return;
    }
    if (preset === "mobile-frame") {
      const wrapped = renderMobileFrame(input.canvas, params);
      ctx.save();
      ctx.clearRect(0, 0, input.width, input.height);
      ctx.drawImage(wrapped, 0, 0, input.width, input.height);
      ctx.restore();
      return;
    }
    if (preset === "terminal") {
      drawTerminal(ctx, { width: input.width, height: input.height, ...params });
      return;
    }
    if (preset === "code-editor") {
      drawCodeEditor(ctx, { width: input.width, height: input.height, ...params });
    }
  },
});

