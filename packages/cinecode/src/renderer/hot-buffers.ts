import { createContext, createCanvas } from "./composite/engine.js";
import type { Canvas, SKRSContext2D } from "@napi-rs/canvas";

/** Session-scoped reusable CPU pixel buffers and scratch canvases for hot frame loops. */
export interface HotBufferPool {
  getNormalizedScratch(length: number): Float32Array;
  getDitherUint8Scratch(length: number): Uint8ClampedArray;
  getRgba64Scratch(byteLength: number): Buffer;
  getPrecisionCanvas(width: number, height: number): Canvas;
  getDitherCanvas(width: number, height: number): { readonly canvas: Canvas; readonly ctx: SKRSContext2D };
  dispose(): void;
}

export function createHotBufferPool(): HotBufferPool {
  let normalizedBacking = new Float32Array(0);
  let ditherUint8Backing = new Uint8ClampedArray(0);
  let rgba64Backing = Buffer.alloc(0);
  let precisionCanvas: Canvas | null = null;
  let ditherEntry: { readonly canvas: Canvas; readonly ctx: SKRSContext2D } | null = null;

  return {
    getNormalizedScratch(length) {
      if (normalizedBacking.length < length) {
        normalizedBacking = new Float32Array(length);
      }
      return normalizedBacking.length === length ? normalizedBacking : normalizedBacking.subarray(0, length);
    },

    getDitherUint8Scratch(length) {
      if (ditherUint8Backing.length !== length) {
        ditherUint8Backing = new Uint8ClampedArray(length);
      }
      return ditherUint8Backing;
    },

    getRgba64Scratch(byteLength) {
      if (rgba64Backing.byteLength < byteLength) {
        rgba64Backing = Buffer.allocUnsafe(byteLength);
      }
      return rgba64Backing.byteLength === byteLength ? rgba64Backing : rgba64Backing.subarray(0, byteLength);
    },

    getPrecisionCanvas(width, height) {
      const w = Math.max(1, width);
      const h = Math.max(1, height);
      if (!precisionCanvas || precisionCanvas.width !== w || precisionCanvas.height !== h) {
        precisionCanvas = createCanvas(w, h);
      } else {
        const ctx = createContext(precisionCanvas, "float16");
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, w, h);
        ctx.restore();
      }
      return precisionCanvas;
    },

    getDitherCanvas(width, height) {
      const w = Math.max(1, width);
      const h = Math.max(1, height);
      if (!ditherEntry || ditherEntry.canvas.width !== w || ditherEntry.canvas.height !== h) {
        const canvas = createCanvas(w, h);
        const ctx = createContext(canvas);
        ditherEntry = { canvas, ctx };
      }
      return ditherEntry;
    },

    dispose() {
      normalizedBacking = new Float32Array(0);
      ditherUint8Backing = new Uint8ClampedArray(0);
      rgba64Backing = Buffer.alloc(0);
      precisionCanvas = null;
      ditherEntry = null;
    },
  };
}
