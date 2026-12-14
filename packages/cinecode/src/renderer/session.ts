import { createCanvas, createContext, disposeCompositePools } from "./composite/engine.js";
import { resetTempCanvasPool } from "../effects/engine.js";
import {
  ByteBoundedCache,
  createCanvasPool,
  unregisterByteCache,
} from "./pool.js";
import type { Canvas } from "@napi-rs/canvas";
import type { ExtractedFrame } from "../media/frames.js";
import type { CubeTexture } from "../model-3d/environment/cubeMap.js";
import type { Model3dRenderer } from "../model-3d/renderer.js";
import type { CompositionIndex } from "./engine-types.js";
import { getProcessCacheRegistry, releaseSessionCaches } from "./cache-registry.js";
import { createHotBufferPool } from "./hot-buffers.js";
import type { StaticLayerEntry } from "./static-cache.js";
import {
  canvasBytes,
  canvasPairBytes,
  type CreateRenderSessionOptions,
  type FrameSurfaceState,
  type RenderSession,
} from "./session-types.js";

export type { CreateRenderSessionOptions, FrameSurfaceState, RenderSession };

let liveSessionCount = 0;

export function getLiveSessionCount(): number {
  return liveSessionCount;
}

export function resetLiveSessionCount(): void {
  liveSessionCount = 0;
}

let sessionCounter = 0;

export function createRenderSession(idOrOptions?: string | CreateRenderSessionOptions): RenderSession {
  const opts = typeof idOrOptions === "string" ? { id: idOrOptions } : (idOrOptions ?? {});
  const isJob = opts.id !== "fallback";
  if (isJob) liveSessionCount++;
  const sessionId = opts.id ?? `session-${++sessionCounter}`;

  const registry = getProcessCacheRegistry();
  const globalService = registry.getService();
  const totalMax = globalService.maxBytes;

  const imageLimit = Math.max(16 * 1024 * 1024, Math.floor(totalMax * 0.20));
  const videoLimit = Math.max(32 * 1024 * 1024, Math.floor(totalMax * 0.30));
  const rgbaLimit = Math.max(8 * 1024 * 1024, Math.floor(totalMax * 0.10));
  const canvasLimit = Math.max(32 * 1024 * 1024, Math.floor(totalMax * 0.25));

  const imageCache = new ByteBoundedCache<string, Canvas>(`${sessionId}:images`, imageLimit, canvasBytes, undefined, globalService);
  const rgbaBufferCache = new ByteBoundedCache<string, Uint8ClampedArray>(`${sessionId}:rgba`, rgbaLimit, (arr) => arr.byteLength, undefined, globalService);
  const videoFrameCache = new ByteBoundedCache<string, ExtractedFrame>(`${sessionId}:video-frames`, videoLimit, (f) => f.buffer.byteLength, undefined, globalService);
  const videoFrameOrigin = new Map<string, string>();
  const drawBufferCache = new ByteBoundedCache<string, [Canvas, Canvas]>(`${sessionId}:draw-buffers`, canvasLimit, canvasPairBytes, undefined, globalService);
  const renderTargetCache = new ByteBoundedCache<string, Canvas>(`${sessionId}:render-targets`, canvasLimit, canvasBytes, undefined, globalService);
  const groupCanvasCache = new ByteBoundedCache<string, Canvas>(`${sessionId}:group-canvases`, canvasLimit, canvasBytes, undefined, globalService);
  const transitionCanvasCache = new ByteBoundedCache<string, [Canvas, Canvas]>(`${sessionId}:transition-buffers`, canvasLimit, canvasPairBytes, undefined, globalService);
  const transparentCanvasCache = new ByteBoundedCache<string, Canvas>(`${sessionId}:transparent-canvases`, canvasLimit, canvasBytes, undefined, globalService);
  const particleCanvasCache = new ByteBoundedCache<string, Canvas>(`${sessionId}:particle-canvases`, canvasLimit, canvasBytes, undefined, globalService);
  const noiseTextureCache = new ByteBoundedCache<string, Canvas>(`${sessionId}:noise-textures`, canvasLimit, canvasBytes, undefined, globalService);
  const skyboxCache = new Map<string, Promise<CubeTexture>>();
  const videoFrameCanvasPool = new ByteBoundedCache<string, Canvas>(`${sessionId}:video-canvas-pool`, canvasLimit, canvasBytes, undefined, globalService);
  const model3dRendererCache = new Map<string, Model3dRenderer>();
  const chromaKeyCanvasCache = new ByteBoundedCache<string, Canvas>(`${sessionId}:chromakey`, canvasLimit, canvasBytes, undefined, globalService);
  const scaledSurfaceCache = new ByteBoundedCache<string, Canvas>(`${sessionId}:scaled-surfaces`, canvasLimit, canvasBytes, undefined, globalService);
  const staticLayerCache = new ByteBoundedCache<string, StaticLayerEntry>(`${sessionId}:static-layers`, canvasLimit, (entry) => canvasBytes(entry.canvas), undefined, globalService);
  const effectTempCanvases = new ByteBoundedCache<string, Canvas>(`${sessionId}:effect-canvases`, canvasLimit, canvasBytes, undefined, globalService);
  const matteCanvasPool = new Map<string, Canvas>();
  const tempCanvasPool: Canvas[] = [];
  const boundedLayerPool = createCanvasPool(8);
  const hotBuffers = createHotBufferPool();
  const imageDataPool = new Map<string, import("@napi-rs/canvas").ImageData>();
  const indexCache = new WeakMap<object, CompositionIndex>();
  const assetDigests = new Map<string, string>(opts.assetDigests);

  const allCaches = [
    imageCache,
    rgbaBufferCache,
    videoFrameCache,
    drawBufferCache,
    renderTargetCache,
    groupCanvasCache,
    transitionCanvasCache,
    transparentCanvasCache,
    particleCanvasCache,
    noiseTextureCache,
    videoFrameCanvasPool,
    chromaKeyCanvasCache,
    scaledSurfaceCache,
    staticLayerCache,
    effectTempCanvases,
  ];

  const session: RenderSession = {
    id: sessionId,
    isDisposed: false,
    lastFrameSurface: null,
    lastFrameSignature: null,
    consecutiveFullRedraws: 0,

    imageCache,
    rgbaBufferCache,
    hotBuffers,
    videoFrameCache,
    videoFrameOrigin,
    drawBufferCache,
    renderTargetCache,
    groupCanvasCache,
    transitionCanvasCache,
    transparentCanvasCache,
    particleCanvasCache,
    noiseTextureCache,
    skyboxCache,
    videoFrameCanvasPool,
    model3dRendererCache,
    chromaKeyCanvasCache,
    scaledSurfaceCache,
    staticLayerCache,
    effectTempCanvases,
    matteCanvasPool,
    tempCanvasPool,
    imageDataPool,
    indexCache,
    assetDigests,

    mediaCache: opts.mediaCache ?? null,
    disableLocalVideoDecode: opts.disableLocalVideoDecode ?? false,
    rootDir: opts.rootDir,
    mediaDir: opts.mediaDir,
    deterministic: opts.deterministic,

    getRenderTarget(width, height) {
      const key = `${width}x${height}`;
      let c = renderTargetCache.get(key);
      if (!c) {
        c = createCanvas(width, height);
        renderTargetCache.set(key, c);
      }
      return c;
    },

    getDrawBuffers(width, height) {
      const key = `${width}x${height}`;
      let pair = drawBufferCache.get(key);
      if (!pair) {
        pair = [createCanvas(width, height), createCanvas(width, height)];
        drawBufferCache.set(key, pair);
      }
      return pair;
    },

    getGroupCanvas(width, height) {
      const key = `${width}x${height}`;
      let c = groupCanvasCache.get(key);
      if (!c) {
        c = createCanvas(width, height);
        groupCanvasCache.set(key, c);
      }
      return c;
    },

    getTransitionBuffers(width, height) {
      const key = `${width}x${height}`;
      let pair = transitionCanvasCache.get(key);
      if (!pair) {
        pair = [createCanvas(width, height), createCanvas(width, height)];
        transitionCanvasCache.set(key, pair);
      }
      return pair;
    },

    getTransparentCanvas(width, height) {
      const key = `${width}x${height}`;
      let canvas = transparentCanvasCache.get(key);
      if (!canvas) {
        canvas = createCanvas(width, height);
        transparentCanvasCache.set(key, canvas);
      }
      const ctx = createContext(canvas);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.restore();
      return canvas;
    },

    getParticleCanvas(width, height) {
      const key = `${width}x${height}`;
      let c = particleCanvasCache.get(key);
      if (!c) {
        c = createCanvas(width, height);
        particleCanvasCache.set(key, c);
      }
      return c;
    },

    getNoiseTexture(width, height) {
      const key = `${width}x${height}`;
      let c = noiseTextureCache.get(key);
      if (!c) {
        c = createCanvas(width, height);
        noiseTextureCache.set(key, c);
      }
      return c;
    },

    getChromaKeyCanvas(width, height) {
      const key = `${width}x${height}`;
      let c = chromaKeyCanvasCache.get(key);
      if (!c) {
        c = createCanvas(width, height);
        chromaKeyCanvasCache.set(key, c);
      }
      return c;
    },

    getScaledSurface(width, height) {
      const key = `${width}x${height}`;
      let canvas = scaledSurfaceCache.get(key);
      if (!canvas) {
        canvas = createCanvas(width, height);
        scaledSurfaceCache.set(key, canvas);
      }
      return canvas;
    },

    getTempCanvas(width, height) {
      const canvas = tempCanvasPool.pop() ?? createCanvas(width, height);
      canvas.width = width;
      canvas.height = height;
      return canvas;
    },

    getImageData(ctx, width, height) {
      const key = `${width}x${height}`;
      let imgData = imageDataPool.get(key);
      if (!imgData) {
        imgData = ctx.createImageData(width, height);
        imageDataPool.set(key, imgData);
      }
      return imgData;
    },

    acquireBoundedLayer(width, height, options) {
      return boundedLayerPool.acquire(width, height, options);
    },

    releaseBoundedLayer(entry) {
      boundedLayerPool.release(entry);
    },

    clearTempCanvases() {
      tempCanvasPool.length = 0;
    },

    getCacheStats() {
      return allCaches.map((c) => c.stats());
    },

    dispose() {
      if (this.isDisposed) return;
      this.isDisposed = true;
      if (isJob) liveSessionCount = Math.max(0, liveSessionCount - 1);
      this.lastFrameSurface = null;
      this.lastFrameSignature = null;
      hotBuffers.dispose();
      for (const c of allCaches) {
        c.clear();
        unregisterByteCache(c);
      }
      for (const renderer of model3dRendererCache.values()) {
        try {
          renderer?.dispose?.();
        // Note: handled: best-effort operation; failure is non-fatal
        } catch {
          // Note: best-effort disposal
        }
      }
      model3dRendererCache.clear();
      videoFrameOrigin.clear();
      skyboxCache.clear();
      matteCanvasPool.clear();
      tempCanvasPool.length = 0;
      boundedLayerPool.clear();
      imageDataPool.clear();
      assetDigests.clear();
      releaseSessionCaches(sessionId);
      if (liveSessionCount === 0 || !isJob) {
        disposeCompositePools();
        resetTempCanvasPool();
      }
      this.mediaCache = null;
    },
  };

  return session;
}

let fallbackSession: RenderSession | null = null;

export function getFallbackSession(): RenderSession {
  if (!fallbackSession || fallbackSession.isDisposed) {
    fallbackSession = createRenderSession("fallback");
  }
  return fallbackSession;
}
