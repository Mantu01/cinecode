import type { Canvas, ImageData, SKRSContext2D } from "@napi-rs/canvas";
import type { ExtractedFrame } from "../media/frames.js";
import type { MediaCache } from "../media/cache.js";
import type { CubeTexture } from "../model-3d/environment/cubeMap.js";
import type { Model3dRenderer } from "../model-3d/renderer.js";
import type { CompositionIndex } from "./engine-types.js";
import type { HotBufferPool } from "./hot-buffers.js";
import type { Rect } from "./layout/engine.js";
import type { ByteBoundedCache, CacheStats, CanvasAcquireOptions, CanvasPoolEntry } from "./pool.js";
import type { StaticLayerEntry } from "./static-cache.js";

export function canvasBytes(canvas: Canvas): number {
  return canvas.width * canvas.height * 4;
}

export function canvasPairBytes(pair: [Canvas, Canvas]): number {
  return canvasBytes(pair[0]) + canvasBytes(pair[1]);
}

export interface FrameSurfaceState {
  readonly composition: object;
  readonly frame: number;
  readonly rects: readonly Rect[];
  readonly canvas: Canvas;
}

export interface RenderSession {
  readonly id: string;
  isDisposed: boolean;
  lastFrameSurface: FrameSurfaceState | null;
  lastFrameSignature: string | null;
  consecutiveFullRedraws: number;

  readonly imageCache: ByteBoundedCache<string, Canvas>;
  readonly rgbaBufferCache: ByteBoundedCache<string, Uint8ClampedArray>;
  readonly hotBuffers: HotBufferPool;
  readonly videoFrameCache: ByteBoundedCache<string, ExtractedFrame>;
  readonly videoFrameOrigin: Map<string, string>;
  readonly drawBufferCache: ByteBoundedCache<string, [Canvas, Canvas]>;
  readonly renderTargetCache: ByteBoundedCache<string, Canvas>;
  readonly groupCanvasCache: ByteBoundedCache<string, Canvas>;
  readonly transitionCanvasCache: ByteBoundedCache<string, [Canvas, Canvas]>;
  readonly transparentCanvasCache: ByteBoundedCache<string, Canvas>;
  readonly particleCanvasCache: ByteBoundedCache<string, Canvas>;
  readonly noiseTextureCache: ByteBoundedCache<string, Canvas>;
  readonly skyboxCache: Map<string, Promise<CubeTexture>>;
  readonly videoFrameCanvasPool: ByteBoundedCache<string, Canvas>;
  readonly model3dRendererCache: Map<string, Model3dRenderer>;
  readonly chromaKeyCanvasCache: ByteBoundedCache<string, Canvas>;
  readonly scaledSurfaceCache: ByteBoundedCache<string, Canvas>;
  readonly staticLayerCache: ByteBoundedCache<string, StaticLayerEntry>;
  readonly effectTempCanvases: ByteBoundedCache<string, Canvas>;
  readonly matteCanvasPool: Map<string, Canvas>;
  readonly tempCanvasPool: Canvas[];
  readonly imageDataPool: Map<string, ImageData>;
  readonly indexCache: WeakMap<object, CompositionIndex>;
  readonly assetDigests: Map<string, string>;

  mediaCache: MediaCache | null;
  disableLocalVideoDecode: boolean;
  rootDir?: string;
  mediaDir?: string;
  deterministic?: boolean;

  getRenderTarget(width: number, height: number): Canvas;
  getDrawBuffers(width: number, height: number): [Canvas, Canvas];
  getGroupCanvas(width: number, height: number): Canvas;
  getTransitionBuffers(width: number, height: number): [Canvas, Canvas];
  getTransparentCanvas(width: number, height: number): Canvas;
  getParticleCanvas(width: number, height: number): Canvas;
  getNoiseTexture(width: number, height: number): Canvas;
  getChromaKeyCanvas(width: number, height: number): Canvas;
  getScaledSurface(width: number, height: number): Canvas;
  getTempCanvas(width: number, height: number): Canvas;
  getImageData(ctx: SKRSContext2D, width: number, height: number): ImageData;
  acquireBoundedLayer(width: number, height: number, options?: CanvasAcquireOptions): CanvasPoolEntry;
  releaseBoundedLayer(entry: CanvasPoolEntry): void;
  clearTempCanvases(): void;

  getCacheStats(): readonly CacheStats[];
  dispose(): void;
}

export interface CreateRenderSessionOptions {
  readonly id?: string;
  readonly mediaCache?: MediaCache | null;
  readonly disableLocalVideoDecode?: boolean;
  readonly rootDir?: string;
  readonly mediaDir?: string;
  readonly deterministic?: boolean;
  readonly assetDigests?: ReadonlyMap<string, string>;
}
