import { Canvas } from "@napi-rs/canvas";
import type { EffectInput, EffectProcessor } from "./engine.js";
import { defineEffect, getTempCanvas } from "./engine.js";
import { withFramePixels } from "./kernels/index.js";
import { calculateCoC, type DepthBuffer } from "../model-3d/depth-pass.js";
import { uniformMargin } from "../renderer/bounds/margins.js";

export type BokehShape = "circular" | "hexagonal" | "octagonal";

export interface DepthOfFieldParams {
  focusDistance?: number;
  aperture?: number;
  fStop?: number;
  focalLength?: number;
  bokehShape?: BokehShape;
  depthMap?: Canvas;
  depthBuffer?: Float32Array | DepthBuffer;
  near?: number;
  far?: number;
}

function blendWithBlur(
  input: EffectInput,
  aperture: number,
  alphaAt: (pixel: number, x: number, y: number) => number,
): void {
  const { width, height } = input;
  if (width <= 0 || height <= 0) return;
  const scale = aperture >= 12 ? 4 : aperture >= 4 ? 2 : 1;
  const smallW = Math.max(1, Math.round(width / scale));
  const smallH = Math.max(1, Math.round(height / scale));
  const tmp = getTempCanvas(smallW, smallH, "dof-blur", input.session);
  const tmpCtx = tmp.getContext("2d");
  tmpCtx.clearRect(0, 0, smallW, smallH);
  tmpCtx.imageSmoothingEnabled = true;
  tmpCtx.filter = `blur(${aperture / scale}px)`;
  tmpCtx.drawImage(input.canvas, 0, 0, smallW, smallH);
  tmpCtx.filter = "none";
  const blurredData = tmpCtx.getImageData(0, 0, smallW, smallH).data;

  withFramePixels(input, (data) => {
    for (let y = 0; y < height; y += 1) {
      const sy = Math.min(smallH - 1, Math.floor((y * smallH) / height));
      const rowBlur = sy * smallW;
      for (let x = 0; x < width; x += 1) {
        const sx = Math.min(smallW - 1, Math.floor((x * smallW) / width));
        const bIdx = (rowBlur + sx) * 4;
        const pixel = y * width + x;
        const alpha = alphaAt(pixel, x, y);
        const inv = 1 - alpha;
        const idx = pixel * 4;
        data[idx] = Math.round(blurredData[bIdx]! * inv + data[idx]! * alpha);
        data[idx + 1] = Math.round(blurredData[bIdx + 1]! * inv + data[idx + 1]! * alpha);
        data[idx + 2] = Math.round(blurredData[bIdx + 2]! * inv + data[idx + 2]! * alpha);
      }
    }
  });
}

export function depthOfField(input: EffectInput, params: DepthOfFieldParams): void {
  const focusDistance = params.focusDistance ?? 0.5;
  const aperture = params.aperture ?? 10;
  const fStop = params.fStop;
  const focalLength = params.focalLength ?? 0.05;

  if (params.depthBuffer) {
    const data = params.depthBuffer instanceof Float32Array ? params.depthBuffer : params.depthBuffer.data;
    const stop = fStop ?? 2.8;
    blendWithBlur(input, aperture, (pixel) => {
      const coc = calculateCoC(data[pixel] ?? 1.0, focusDistance, focalLength, stop);
      return 1 - Math.min(1, coc * 200);
    });
    return;
  }

  if (params.depthMap) {
    const depthData = params.depthMap.getContext("2d").getImageData(0, 0, input.width, input.height).data;
    blendWithBlur(input, aperture, (pixel) => {
      const depth = depthData[pixel * 4]! / 255;
      if (fStop !== undefined) {
        const coc = calculateCoC(depth, focusDistance, focalLength, fStop);
        return Math.max(0, Math.min(1, 1 - coc * 200));
      }
      return Math.max(0, Math.min(1, 1 - Math.abs(depth - focusDistance) * 2));
    });
    return;
  }

  const cx = input.width * 0.5;
  const cy = input.height * 0.5;
  const maxR = Math.hypot(cx, cy) || 1;
  blendWithBlur(input, aperture, (_pixel, x, y) => {
    const r = Math.hypot(x - cx, y - cy) / maxR;
    return Math.max(0, Math.min(1, 1 - Math.abs(r - focusDistance) * 2));
  });
}

export const depthOfFieldEffect: EffectProcessor = defineEffect({
  name: "depth-of-field",
  cost: "heavy",
  native: false,
  margin: (params) => uniformMargin(Math.max(0, Number(params.aperture ?? 10)) * 3),
  params: {
    focusDistance: { default: 0.5, type: "number" },
    aperture: { default: 10, type: "number" },
  },
  process: (input, params) => {
    depthOfField(input, {
      focusDistance: params.focusDistance as number,
      aperture: params.aperture as number,
    });
  },
});
