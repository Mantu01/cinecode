import type { Composition, DitherMode, FontEntry, MotionBlurSetting, RenderBitDepth, RenderPrecision } from "../core/types/index.js";
import { formatBytes, type ByteBudget } from "./memory.js";
import { createWorkerManager, type FrameManager } from "./workers.js";
import { inProcessFrames } from "./in-process.js";
import type { SharedDecodeService } from "../media/decode-service.js";
import type { MediaCache } from "../media/cache.js";
import type { PluginRegistry } from "../plugin/registry.js";
import type { ExtensionDescriptor } from "../plugin/descriptor.js";
import type { ComponentRegistry } from "../core/define/component-registry.js";
import { hasNonSerializableCanvasHooks } from "../renderer/clip-canvas.js";
import { createCoordinatorAssetProvider } from "./shared-assets.js";

export function createPipelineWorkerManager(params: {
  readonly inProcess: boolean;
  readonly resolvedConcurrency: number;
  readonly processedComposition: Composition;
  readonly seed: number;
  readonly cacheDir: string;
  readonly frameBudget: ByteBudget;
  readonly maxChunkBytes: number;
  readonly chunkSize?: number;
  readonly maxActiveWorkers?: () => number;
  readonly mediaCache?: MediaCache | null;
  readonly fonts?: readonly FontEntry[];
  readonly projectRoot?: string;
  readonly mediaDir?: string;
  readonly frameErrorPolicy?: "auto" | "placeholder" | "repeat-previous" | "abort";
  readonly alpha?: boolean;
  readonly motionBlur?: MotionBlurSetting;
  readonly precision?: RenderPrecision;
  readonly dither?: DitherMode;
  readonly bitDepth?: RenderBitDepth;
  readonly colorTransform?: { readonly from: import("../renderer/color/profiles.js").ColorSpace; readonly to: import("../renderer/color/profiles.js").ColorSpace };
  readonly registry: PluginRegistry;
  readonly componentRegistry?: ComponentRegistry;
  readonly extensionDescriptor: ExtensionDescriptor;
  readonly binaries?: { readonly ffmpegPath?: string; readonly ffprobePath?: string };
  readonly verbose: boolean;
  readonly deterministic?: boolean;
  readonly decodeService: SharedDecodeService;
  readonly onWarning: (msg: string) => void;
}): FrameManager {
  const {
    inProcess,
    resolvedConcurrency,
    processedComposition,
    seed,
    cacheDir,
    frameBudget,
    maxChunkBytes,
    chunkSize,
    maxActiveWorkers,
    mediaCache,
    fonts,
    projectRoot,
    mediaDir,
    frameErrorPolicy,
    alpha,
    motionBlur,
    precision,
    dither,
    bitDepth,
    colorTransform,
    registry,
    extensionDescriptor,
    binaries,
    verbose,
    deterministic,
    decodeService,
    onWarning,
  } = params;

  const workerPlugins = registry.getAll().map((entry) => ({
    name: entry.plugin.manifest.name,
    source: entry.source,
    options: entry.options,
  }));

  const assetProvider = createCoordinatorAssetProvider(decodeService, {
    rootDir: projectRoot ?? process.cwd(),
    mediaDir: mediaDir ?? "media",
  });

  const workerManagerOptions = {
    concurrency: resolvedConcurrency,
    composition: processedComposition,
    seed,
    cacheDir,
    budget: frameBudget,
    maxChunkBytes,
    chunkSize,
    maxActiveWorkers,
    mediaCache,
    fonts,
    projectRoot: projectRoot ?? process.cwd(),
    mediaDir: mediaDir ?? "media",
    errorPolicy: frameErrorPolicy ?? "placeholder",
    alpha,
    motionBlur,
    precision,
    dither,
    bitDepth,
    colorTransform,
    plugins: workerPlugins,
    extensions: extensionDescriptor,
    binaries,
    verbose,
    deterministic,
    cacheProvider: assetProvider.single,
    batchCacheProvider: assetProvider.batch,
    onMemoryWarning: (usage: number, budget: number) => {
      onWarning(
        `[CC7100] render chunk memory usage at ${formatBytes(usage)} of ${formatBytes(budget)} — reducing chunk size is recommended`,
      );
    },
  };

  const runInProcess = inProcess || hasNonSerializableCanvasHooks(processedComposition, params.componentRegistry);
  return runInProcess
    ? inProcessFrames({ ...workerManagerOptions, componentRegistry: params.componentRegistry })
    : createWorkerManager(workerManagerOptions);
}
