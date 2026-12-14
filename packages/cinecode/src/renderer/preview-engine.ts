import type { Canvas } from "@napi-rs/canvas";
import type { Composition, VisualClip } from "../core/types/index.js";
import type { MediaCache } from "../media/cache.js";
import { createFrameProfilerCollector, type FrameRenderProfile } from "./profiler.js";
import { createRenderSession, renderFrame, type RenderSessionState } from "./engine.js";
import { createRenderRuntime, getDefaultRenderRuntime, type RenderRuntime } from "./runtime.js";
import { clampResolutionScale, qualityFromScale, type QualityLevel, type ResolutionScale } from "./scale.js";

// Built-in effects with no cheaper preview variant when effectsMode === "fast"
export const EXPENSIVE_EFFECTS: readonly string[] = [
  "optical-flow",
  "volumetric-lighting",
  "volumetric",
  "raymarch",
  "raytrace",
];

export type EffectsPreviewMode = "auto" | "full" | "fast" | "off";

export interface PreviewCameraState {
  readonly orbit?: { readonly theta: number; readonly phi: number };
  readonly pan?: { readonly x: number; readonly y: number };
  readonly zoom?: number;
  readonly presetId?: string;
  readonly backend?: "auto" | "software" | "webgl";
}

export interface PreviewLayerState {
  readonly hiddenTrackIds?: ReadonlySet<string> | readonly string[];
  readonly soloTrackIds?: ReadonlySet<string> | readonly string[];
  readonly mutedTrackIds?: ReadonlySet<string> | readonly string[];
  readonly hiddenClipIds?: ReadonlySet<string> | readonly string[];
}

export interface FastPreviewOptions {
  readonly seed?: number;
  readonly scale?: ResolutionScale | number;
  readonly bypassEffects?: boolean;
  readonly effectsMode?: EffectsPreviewMode;
  readonly nearestNeighbor?: boolean;
  readonly camera?: PreviewCameraState;
  readonly layerState?: PreviewLayerState;
  readonly runtime?: RenderRuntime;
  readonly session?: RenderSessionState;
  readonly mediaCache?: MediaCache | null;
  readonly profile?: boolean;
}

export interface FastPreviewBuildOptions {
  readonly effectsMode?: EffectsPreviewMode;
  readonly bypassEffects?: boolean;
  readonly camera?: PreviewCameraState;
  readonly layerState?: PreviewLayerState;
  readonly runtime?: RenderRuntime;
  readonly session?: RenderSessionState;
  readonly mediaCache?: MediaCache | null;
  readonly profile?: boolean;
}

export interface PreviewRenderResult {
  readonly canvas: Canvas;
  readonly frame: number;
  readonly time: number;
  readonly scale: ResolutionScale;
  readonly quality: QualityLevel;
  readonly effectsMode: EffectsPreviewMode;
  readonly renderTimeMs: number;
  readonly profile?: FrameRenderProfile;
}

function isExpensiveName(name: string): boolean {
  const normalized = name.toLowerCase();
  return EXPENSIVE_EFFECTS.some((effect) => normalized === effect || normalized.includes(effect));
}

export function resolveEffectsMode(options: { readonly effectsMode?: EffectsPreviewMode; readonly bypassEffects?: boolean }): EffectsPreviewMode {
  if (options.effectsMode) return options.effectsMode;
  return options.bypassEffects === false ? "full" : "fast";
}

/** Honors effect cost ("light"|"medium"|"heavy") and essential flag per effectsMode. */
export function shouldSkipPreviewEffect(
  name: string,
  mode: EffectsPreviewMode,
  runtime: RenderRuntime = getDefaultRenderRuntime(),
): boolean {
  if (mode === "off") return true;
  if (mode === "full" || mode === "auto") return false;
  const proc = runtime.resolveEffect(name);
  if (proc) {
    if (proc.essential === true) return false;
    return proc.cost === "heavy";
  }
  return isExpensiveName(name);
}

function toIdSet(values?: ReadonlySet<string> | readonly string[]): ReadonlySet<string> {
  if (!values) return new Set();
  return values instanceof Set ? values : new Set(values);
}

function clipIdentifier(clip: unknown, index: number): string {
  const rec = clip as { id?: string; name?: string };
  return rec.id ?? rec.name ?? `clip-${index}`;
}

function patchClipForPreview<T>(
  clip: T,
  mode: EffectsPreviewMode,
  runtime: RenderRuntime,
  camera?: PreviewCameraState,
  hiddenClips?: ReadonlySet<string>,
): T | null {
  const rec = clip as { id?: string; name?: string; type?: string; effects?: readonly { name: string }[]; children?: readonly unknown[] };
  if (hiddenClips && ((rec.id && hiddenClips.has(rec.id)) || (rec.name && hiddenClips.has(rec.name)))) {
    return null;
  }
  let current: T = clip;
  if (rec.effects && rec.effects.length > 0 && mode !== "full" && mode !== "auto") {
    current = {
      ...current,
      effects: rec.effects.filter((effect) => !shouldSkipPreviewEffect(effect.name, mode, runtime)),
    } as T;
  }
  if (rec.type === "group" && Array.isArray(rec.children)) {
    const nextChildren = rec.children
      .map((child) => patchClipForPreview(child, mode, runtime, camera, hiddenClips))
      .filter((child): child is NonNullable<typeof child> => child !== null);
    current = { ...current, children: nextChildren } as T;
  }
  if (camera && (rec.type === "model3d" || rec.type === "multiCamera")) {
    current = { ...current, previewCamera: camera } as unknown as T;
  }
  return current;
}

/** Filters preview composition effects/layers while preserving full layout metrics. */
export function buildFastPreviewComposition(
  composition: Composition,
  scale = 1,
  bypassOrOptions: boolean | FastPreviewBuildOptions = true,
  legacyCamera?: PreviewCameraState,
): Composition {
  const opts: FastPreviewBuildOptions = typeof bypassOrOptions === "boolean"
    ? { bypassEffects: bypassOrOptions, camera: legacyCamera }
    : bypassOrOptions;
  const mode = resolveEffectsMode(opts);
  const runtime = opts.runtime ?? getDefaultRenderRuntime();
  const camera = opts.camera ?? legacyCamera;
  const hiddenTracks = toIdSet(opts.layerState?.hiddenTrackIds);
  const soloTracks = toIdSet(opts.layerState?.soloTrackIds);
  const mutedTracks = toIdSet(opts.layerState?.mutedTrackIds);
  const hiddenClips = toIdSet(opts.layerState?.hiddenClipIds);
  const hasSolo = soloTracks.size > 0;

  const tracks = composition.rootTimeline.tracks.map((track, trackIdx) => {
    const trackId = track.name ?? `track-${trackIdx}`;
    const hidden = hiddenTracks.has(trackId) || (hasSolo && !soloTracks.has(trackId));
    const muted = track.muted === true || mutedTracks.has(trackId);
    if (hidden) {
      return { ...track, muted: true, clips: [] as VisualClip[] } as typeof track;
    }
    const nextClips = track.clips
      .filter((clip, idx) => !hiddenClips.has(clipIdentifier(clip, idx)))
      .map((clip) => patchClipForPreview(clip, mode, runtime, camera, hiddenClips))
      .filter((clip): clip is NonNullable<typeof clip> => clip !== null);
    return { ...track, ...(muted ? { muted: true } : {}), clips: nextClips } as typeof track;
  });

  const postProcessing = composition.postProcessing;
  return {
    ...composition,
    previewScale: scale,
    rootTimeline: { ...composition.rootTimeline, tracks },
    ...(postProcessing
      ? {
          postProcessing: {
            ...postProcessing,
            previewMode: true,
            resolutionScale: scale,
            effects: mode === "full" || mode === "auto"
              ? postProcessing.effects
              : (postProcessing.effects ?? []).filter((effect) => !shouldSkipPreviewEffect(effect.name, mode, runtime)),
          },
        }
      : {}),
  };
}

export class PreviewEngine {
  private readonly composition: Composition;
  private scale: ResolutionScale;
  private readonly seed: number;
  private effectsMode: EffectsPreviewMode;
  private camera?: PreviewCameraState;
  private layerState?: PreviewLayerState;
  private cachedFast?: { readonly key: string; readonly comp: Composition };
  private readonly runtime: RenderRuntime;
  private readonly session: RenderSessionState;
  private readonly ownsSession: boolean;
  private readonly profileEnabled: boolean;

  constructor(composition: Composition, options: FastPreviewOptions = {}) {
    this.composition = composition;
    this.scale = clampResolutionScale(options.scale ?? 0.5);
    this.seed = options.seed ?? 0;
    this.effectsMode = resolveEffectsMode(options);
    this.camera = options.camera;
    this.layerState = options.layerState;
    this.runtime = options.runtime ?? createRenderRuntime(undefined, "preview");
    this.ownsSession = options.session === undefined;
    this.session = options.session ?? createRenderSession({ mediaCache: options.mediaCache ?? null });
    this.profileEnabled = options.profile !== false;
  }

  setScale(scale: ResolutionScale | number): void { this.scale = clampResolutionScale(scale); }
  setCamera(camera?: PreviewCameraState): void { this.camera = camera; }
  getCamera(): PreviewCameraState | undefined { return this.camera; }
  setEffectsMode(mode: EffectsPreviewMode): void { this.effectsMode = mode; }
  getEffectsMode(): EffectsPreviewMode { return this.effectsMode; }
  setLayerState(layerState?: PreviewLayerState): void { this.layerState = layerState; }
  getLayerState(): PreviewLayerState | undefined { return this.layerState; }
  getReducedEffects(): boolean { return this.effectsMode === "fast" || this.effectsMode === "off"; }
  dispose(): void { if (this.ownsSession) this.session.dispose(); }
  getScale(): ResolutionScale { return this.scale; }
  getQuality(): QualityLevel { return qualityFromScale(this.scale); }

  private cacheKey(): string {
    const ls = this.layerState;
    const layers = ls ? JSON.stringify({
      h: [...toIdSet(ls.hiddenTrackIds)].sort(),
      s: [...toIdSet(ls.soloTrackIds)].sort(),
      m: [...toIdSet(ls.mutedTrackIds)].sort(),
      c: [...toIdSet(ls.hiddenClipIds)].sort(),
    }) : "none";
    return `${this.scale}:${this.effectsMode}:${JSON.stringify(this.camera ?? null)}:${layers}`;
  }

  async render(frame: number): Promise<PreviewRenderResult> {
    // Note: nondeterminism-allowed: preview frame timing telemetry only
    const started = Date.now();
    const key = this.cacheKey();
    let cachedFast = this.cachedFast;
    let firstForKey = false;
    if (!cachedFast || cachedFast.key !== key) {
      firstForKey = true;
      cachedFast = {
        key,
        comp: buildFastPreviewComposition(this.composition, this.scale, {
          effectsMode: this.effectsMode,
          camera: this.camera,
          layerState: this.layerState,
          runtime: this.runtime,
        }),
      };
      this.cachedFast = cachedFast;
    }
    const profiler = this.profileEnabled ? createFrameProfilerCollector() : undefined;
    const result = await renderFrame(cachedFast.comp, frame, this.seed, {
      runtime: this.runtime,
      resolutionScale: this.scale,
      session: this.session,
      previewMode: true,
      skipValidation: !firstForKey,
      ...(profiler ? { profiler } : {}),
    });
    return {
      canvas: result.canvas,
      frame: result.frame,
      time: result.time,
      scale: this.scale,
      quality: qualityFromScale(this.scale),
      effectsMode: this.effectsMode,
      // Note: nondeterminism-allowed: preview frame timing telemetry only
      renderTimeMs: Date.now() - started,
      ...(result.profile ? { profile: result.profile } : {}),
    };
  }
}

export function createPreviewEngine(composition: Composition, options: FastPreviewOptions = {}): PreviewEngine {
  return new PreviewEngine(composition, options);
}

export function downscaleNearest(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  scale: number,
): { data: Uint8ClampedArray; width: number; height: number } {
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));
  const output = new Uint8ClampedArray(targetWidth * targetHeight * 4);
  for (let y = 0; y < targetHeight; y += 1) {
    const sourceY = Math.min(height - 1, Math.floor(y / scale));
    for (let x = 0; x < targetWidth; x += 1) {
      const sourceX = Math.min(width - 1, Math.floor(x / scale));
      const sourceIndex = (sourceY * width + sourceX) * 4;
      const targetIndex = (y * targetWidth + x) * 4;
      output[targetIndex] = pixels[sourceIndex]!;
      output[targetIndex + 1] = pixels[sourceIndex + 1]!;
      output[targetIndex + 2] = pixels[sourceIndex + 2]!;
      output[targetIndex + 3] = pixels[sourceIndex + 3]!;
    }
  }
  return { data: output, width: targetWidth, height: targetHeight };
}
