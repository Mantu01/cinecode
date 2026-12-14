import { initCanvasBackend } from "../renderer/canvas-init.js";
import { join, resolve } from "node:path";
import { parentPort } from "node:worker_threads";
import { ensureUnifiedModuleHook, setHookProjectContext } from "../loader/ts-hook.js";
import type { Composition } from "../core/types/index.js";
import {
  primeVideoFramesForRange,
  createRenderSession,
} from "../renderer/engine.js";
import { createMediaCache } from "../media/cache.js";
import { registerProjectFonts } from "../renderer/text/fonts.js";
import { setUseSystemFonts } from "../renderer/text/font-fallback.js";
import { setExtensions } from "../extensions/index.js";
import { installExtensionDescriptor } from "../plugin/descriptor.js";
import { loadPlugin } from "../plugin/loader.js";
import { assertFrameCapability, registerPluginExtensions } from "../plugin/registry.js";
import { createRenderRuntime, type RenderRuntime } from "../renderer/runtime.js";
import { SharedSlotPool, type WorkerSlotView } from "./slot-pool.js";
import { createError, ErrorCode } from "../errors/index.js";
import { setBinaryConfig } from "../binary/resolver.js";
import { setInvocationState } from "../observability/invocation-context.js";
import {
  disableWorkerLocalDecode,
  resetWorkerLocalDecode,
  fetchRemoteFrames,
  disposeRemoteCacheClient,
} from "./worker-remote-frames.js";
import {
  type FrameErrorPolicy,
  type ResolvedFrameErrorPolicy,
  type FrameFailure,
  DEFAULT_MAX_CONSECUTIVE_FAILURES,
  resolveFrameErrorPolicy,
} from "./frame-policy.js";
import { renderFrameBatch } from "./frame-batch.js";
import { serializeWorkerError } from "./worker-errors.js";
import {
  buildChunkDonePayload,
  packWorkerTransferFrames,
  type ChunkInput,
  type InitMessage,
  type WorkerMessage,
  type WorkerOutput,
  type WorkerStartup,
  type WorkerState,
} from "./worker-ipc.js";

ensureUnifiedModuleHook();

export type { FrameErrorPolicy, FrameFailure };


async function processFrames(
  composition: Composition,
  seed: number,
  frames: readonly number[],
  policy: ResolvedFrameErrorPolicy,
  maxConsecutiveFailures: number,
  frameWidth: number,
  frameHeight: number,
  runtime: RenderRuntime,
  alpha: boolean,
  motionBlur?: import("../core/types/index.js").MotionBlurSetting,
  precision?: import("../core/types/index.js").RenderPrecision,
  dither?: import("../core/types/index.js").DitherMode,
  bitDepth?: import("../core/types/index.js").RenderBitDepth,
  chunkId?: string,
  colorTransform?: { readonly from: import("../renderer/color/profiles.js").ColorSpace; readonly to: import("../renderer/color/profiles.js").ColorSpace },
): Promise<WorkerOutput> {
  initCanvasBackend();
  const session = workerSession;
  if (!session) {
    throw createError(ErrorCode.CC4008, { path: "worker", reason: "workerSession not initialized" });
  }
  await primeVideoFramesForRange(composition, frames, session);
  const cacheHits = await fetchRemoteFrames(parentPort, composition, frames, session);
  const slotView = workerSlotView ?? undefined;
  const output = await renderFrameBatch({
    composition,
    seed,
    frames,
    policy,
    maxConsecutiveFailures,
    frameWidth,
    frameHeight,
    runtime,
    session,
    alpha,
    motionBlur,
    precision,
    dither,
    bitDepth,
    colorTransform,
    slotPool: slotView,
    onFrame: slotView
      ? (frame) => {
          if (frame.slotIndex !== undefined) {
            parentPort!.postMessage({
              type: "frame",
              chunkId,
              index: frame.index,
              slotIndex: frame.slotIndex,
            });
          }
        }
      : undefined,
  });
  return { ...output, cacheHits };
}

if (!parentPort) {
  throw createError(
    ErrorCode.CC7004,
    { reason: "frame worker must be run inside a worker thread" },
    { fixHint: "Run renders through the pipeline or CLI; frame-worker.ts is not a standalone entry." },
  );
}

let state: WorkerState | null = null;
let workerSession: import("../renderer/engine.js").RenderSession | null = null;
let workerSlotView: WorkerSlotView | null = null;

function releaseWorkerSession(): void {
  if (workerSession) {
    resetWorkerLocalDecode(workerSession);
    workerSession.dispose();
    workerSession = null;
  }
  if (workerSlotView) {
    workerSlotView.dispose();
    workerSlotView = null;
  }
}

async function initialize(startup: WorkerStartup): Promise<void> {
  const started = Date.now();
  const rootDir = startup.projectRoot ?? process.cwd();
  const mediaDir = startup.mediaDir ? resolve(rootDir, startup.mediaDir) : resolve(rootDir, "media");
  ensureUnifiedModuleHook({ rootDir, mediaDir });
  setHookProjectContext({ rootDir, mediaDir });
  if (startup.deterministic) setUseSystemFonts(false);
  if (startup.verbose !== undefined) setInvocationState({ verbose: startup.verbose });
  if (startup.binaries) {
    setBinaryConfig({
      ffmpegPath: startup.binaries.ffmpegPath,
      ffprobePath: startup.binaries.ffprobePath,
      root: startup.projectRoot,
    });
  }
  if (!startup.compositionJson) {
    throw createError(ErrorCode.CC9001, { reason: "frame worker init payload has no composition" }, {
      fixHint: "Retry the render; if it persists the pipeline sent an invalid worker payload.",
    });
  }
  let composition: Composition;
  try {
    composition = JSON.parse(startup.compositionJson) as Composition;
  } catch (error) {
    throw createError(ErrorCode.CC9001, {
      reason: `frame worker could not parse the composition payload: ${error instanceof Error ? error.message : String(error)}`,
    }, { fixHint: "Retry the render; the composition payload was not valid JSON." });
  }
  const fontResult = registerProjectFonts(startup.fonts, {
    projectRoot: startup.projectRoot ?? process.cwd(),
    mediaDir: startup.mediaDir ?? "media",
  });
  if (fontResult.errors.length > 0) {
    const font = fontResult.errors[0]!;
    throw createError(
      ErrorCode.CC3006,
      { family: font.family, missing: font.message },
      { location: { file: font.path }, fixHint: "Fix the font entry path or register a family available on this machine." },
    );
  }
  releaseWorkerSession();
  const workerMediaCache = createMediaCache(join(startup.cacheDir, "media"));
  workerSession = createRenderSession({
    mediaCache: workerMediaCache,
    disableLocalVideoDecode: true,
    rootDir,
    mediaDir,
    deterministic: startup.deterministic,
  });

  const workerRegistry = await installExtensionDescriptor(
    startup.extensions ?? { version: "1", plugins: [], effects: [], transitions: [] },
    startup.projectRoot,
  );
  if (startup.plugins?.length && (!startup.extensions || startup.extensions.plugins.length === 0)) {
    for (const entry of startup.plugins) {
      if (!entry.source) continue;
      const plugin = await loadPlugin(entry.source, { options: entry.options ?? {}, rootDir: startup.projectRoot });
      assertFrameCapability(plugin);
      registerPluginExtensions(workerRegistry, plugin);
    }
  }
  setExtensions(workerRegistry);
  workerSlotView = startup.slotPool ? SharedSlotPool.fromDescriptor(startup.slotPool) : null;

  state = {
    composition,
    seed: startup.seed,
    cacheDir: startup.cacheDir,
    policy: resolveFrameErrorPolicy(startup.errorPolicy),
    maxConsecutiveFailures: startup.maxConsecutiveFailures ?? DEFAULT_MAX_CONSECUTIVE_FAILURES,
    frameWidth: startup.frameWidth ?? composition.width,
    frameHeight: startup.frameHeight ?? composition.height,
    runtime: createRenderRuntime(workerRegistry, "worker"),
    alpha: startup.alpha === true,
    motionBlur: startup.motionBlur,
    precision: startup.precision,
    dither: startup.dither,
    bitDepth: startup.bitDepth,
    colorTransform: startup.colorTransform,
    crashOnFrame: startup.crashOnFrame,
  };
  parentPort!.postMessage({ type: "ready", startupMs: Date.now() - started });
}

process.once("exit", () => {
  releaseWorkerSession();
  if (parentPort) disposeRemoteCacheClient(parentPort);
});

parentPort.on("message", (msg: WorkerMessage) => {
  const type = (msg as { type?: string }).type;
  if (type === "cache-response" || type === "cache-batch-response") return;
  if (type === "slot-freed") {
    workerSlotView?.notifyFreed();
    return;
  }
  if (type === "init") {
    initialize((msg as InitMessage).payload).catch((error: unknown) => {
      const serialized = serializeWorkerError(error);
      parentPort!.postMessage({ type: "init-error", error: serialized.message, serializedError: serialized });
    });
    return;
  }
  if (type === "reset") {
    releaseWorkerSession();
    state = null;
    parentPort!.postMessage({ type: "reset-complete" });
    return;
  }
  if (type === "shutdown") {
    releaseWorkerSession();
    disposeRemoteCacheClient(parentPort!);
    state = null;
    process.exit(0);
  }
  const current = state;
  if (!current || !workerSession) {
    const serialized = serializeWorkerError(
      createError(ErrorCode.CC4008, { path: "worker", reason: "worker received a chunk before its bootstrap message" }),
    );
    parentPort!.postMessage({ frames: [], error: serialized.message, serializedError: serialized, aborted: true });
    return;
  }
  const chunkId = (msg as ChunkInput).chunkId;
  const chunkFrames = (msg as ChunkInput).frames ?? (msg as { frames?: readonly number[] }).frames;
  if (current.crashOnFrame !== undefined && chunkFrames?.includes(current.crashOnFrame)) {
    process.exit(1);
  }
  disableWorkerLocalDecode(workerSession)
    .then(() =>
      processFrames(
        current.composition,
        current.seed,
        chunkFrames,
        current.policy,
        current.maxConsecutiveFailures,
        current.frameWidth,
        current.frameHeight,
        current.runtime,
        current.alpha,
        current.motionBlur,
        current.precision,
        current.dither,
        current.bitDepth,
        chunkId,
        current.colorTransform,
      ),
    )
    .then((output) => {
      if (workerSlotView) {
        parentPort!.postMessage(buildChunkDonePayload(output, chunkId));
        return;
      }
      const { message, transfer } = packWorkerTransferFrames(output);
      parentPort!.postMessage(message, transfer);
    })
    .catch((error) => {
      const serialized = serializeWorkerError(error);
      parentPort!.postMessage({
        frames: [],
        error: serialized.message,
        serializedError: serialized,
        aborted: true,
        diagnostics: error instanceof Error ? error.stack : undefined,
      });
    });
});
