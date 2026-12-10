import "../renderer/canvas-init.js";
import { resolve } from "node:path";
import { parentPort } from "node:worker_threads";
import { ensureUnifiedModuleHook, setHookProjectContext } from "../loader/ts-hook.js";
import type { Composition, FontEntry } from "../core/types/index.js";
import {
  primeVideoFramesForRange,
  createRenderSession,
  clearRendererCaches,
} from "../renderer/engine.js";
import { registerProjectFonts } from "../renderer/text/fonts.js";
import { setExtensions } from "../extensions/index.js";
import { installExtensionDescriptor, type ExtensionDescriptor } from "../plugin/descriptor.js";
import { loadPlugin } from "../plugin/loader.js";
import { assertFrameCapability, registerPluginExtensions } from "../plugin/registry.js";
import { createRenderRuntime, type RenderRuntime } from "../renderer/runtime.js";
import { frameTransfer } from "./frame-format.js";
import { SharedSlotPool, type SlotPoolDescriptor, type WorkerSlotView } from "./slot-pool.js";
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

ensureUnifiedModuleHook();

export type { FrameErrorPolicy, FrameFailure };

interface WorkerStartup {
  compositionJson: string;
  seed: number;
  cacheDir: string;
  errorPolicy?: FrameErrorPolicy;
  maxConsecutiveFailures?: number;
  frameWidth?: number;
  frameHeight?: number;
  alpha?: boolean;
  motionBlur?: import("../core/types/index.js").MotionBlurSetting;
  precision?: import("../core/types/index.js").RenderPrecision;
  dither?: import("../core/types/index.js").DitherMode;
  bitDepth?: import("../core/types/index.js").RenderBitDepth;
  fonts?: readonly FontEntry[];
  projectRoot?: string;
  mediaDir?: string;
  crashOnFrame?: number;
  plugins?: readonly {
    readonly name: string;
    readonly source?: string;
    readonly options?: Readonly<Record<string, unknown>>;
  }[];
  binaries?: {
    readonly ffmpegPath?: string;
    readonly ffprobePath?: string;
  };
  extensions?: ExtensionDescriptor;
  verbose?: boolean;
  slotPool?: SlotPoolDescriptor;
}

interface ChunkInput {
  frames: readonly number[];
  chunkId?: string;
}

interface WorkerOutput {
  frames: readonly { index: number; buffer: Buffer; slotIndex?: number }[];
  error?: string;
  failures?: readonly FrameFailure[];
  aborted?: boolean;
  diagnostics?: string;
  cacheHits?: number;
}

interface TransportFrame {
  readonly index: number;
  readonly pixels: Uint8Array;
}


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
): Promise<WorkerOutput> {
  const session = workerSession ?? createRenderSession();
  await primeVideoFramesForRange(composition, frames);
  const cacheHits = await fetchRemoteFrames(parentPort, composition, frames);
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

interface InitMessage {
  readonly type: "init";
  readonly payload: WorkerStartup;
}

interface ResetMessage {
  readonly type: "reset";
}

interface ShutdownMessage {
  readonly type: "shutdown";
}

type WorkerMessage = ChunkInput | InitMessage | ResetMessage | ShutdownMessage | { type: "cache-response" };

interface WorkerState {
  readonly composition: Composition;
  readonly seed: number;
  readonly cacheDir: string;
  readonly policy: ResolvedFrameErrorPolicy;
  readonly maxConsecutiveFailures: number;
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly runtime: RenderRuntime;
  readonly alpha: boolean;
  readonly motionBlur?: import("../core/types/index.js").MotionBlurSetting;
  readonly precision?: import("../core/types/index.js").RenderPrecision;
  readonly dither?: import("../core/types/index.js").DitherMode;
  readonly bitDepth?: import("../core/types/index.js").RenderBitDepth;
  readonly crashOnFrame?: number;
}

let state: WorkerState | null = null;
let workerSession: import("../renderer/engine.js").RenderSession | null = null;
let workerSlotView: WorkerSlotView | null = null;

async function initialize(startup: WorkerStartup): Promise<void> {
  const started = Date.now();
  const rootDir = startup.projectRoot ?? process.cwd();
  const mediaDir = startup.mediaDir ? resolve(rootDir, startup.mediaDir) : resolve(rootDir, "media");
  ensureUnifiedModuleHook({ rootDir, mediaDir });
  setHookProjectContext({ rootDir, mediaDir });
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
  if (workerSession) {
    workerSession.dispose();
    workerSession = null;
  }
  workerSession = createRenderSession();
  clearRendererCaches();
  resetWorkerLocalDecode();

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
    crashOnFrame: startup.crashOnFrame,
  };
  parentPort!.postMessage({ type: "ready", startupMs: Date.now() - started });
}

process.once("exit", () => {
  if (workerSession) {
    workerSession.dispose();
    workerSession = null;
  }
  clearRendererCaches();
  if (parentPort) disposeRemoteCacheClient(parentPort);
});

parentPort.on("message", (msg: WorkerMessage) => {
  const type = (msg as { type?: string }).type;
  if (type === "cache-response") return;
  if (type === "init") {
    initialize((msg as InitMessage).payload).catch((error: unknown) => {
      parentPort!.postMessage({
        type: "init-error",
        error: error instanceof Error ? error.message : String(error),
      });
    });
    return;
  }
  if (type === "reset") {
    if (workerSession) {
      workerSession.dispose();
      workerSession = null;
    }
    clearRendererCaches();
    resetWorkerLocalDecode();
    state = null;
    parentPort!.postMessage({ type: "reset-complete" });
    return;
  }
  if (type === "shutdown") {
    if (workerSession) {
      workerSession.dispose();
      workerSession = null;
    }
    clearRendererCaches();
    resetWorkerLocalDecode();
    disposeRemoteCacheClient(parentPort!);
    state = null;
    process.exit(0);
  }
  const current = state;
  if (!current) {
    parentPort!.postMessage({
      frames: [],
      error: "[CC4008] worker received a chunk before its bootstrap message",
      aborted: true,
    });
    return;
  }
  const chunkId = (msg as ChunkInput).chunkId;
  const chunkFrames = (msg as ChunkInput).frames ?? (msg as { frames?: readonly number[] }).frames;
  if (current.crashOnFrame !== undefined && chunkFrames?.includes(current.crashOnFrame)) {
    process.exit(1);
  }
  disableWorkerLocalDecode()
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
      ),
    )
    .then((output) => {
      if (workerSlotView) {
        parentPort!.postMessage({
          type: "chunk-done",
          chunkId,
          frames: output.frames.map((f) => ({ index: f.index, slotIndex: f.slotIndex })),
          error: output.error,
          failures: output.failures,
          aborted: output.aborted,
          diagnostics: output.diagnostics,
          cacheHits: output.cacheHits,
        });
        return;
      }
      const frames: TransportFrame[] = [];
      const transfer: ArrayBuffer[] = [];
      const moved = new Set<ArrayBuffer>();
      for (const frame of output.frames) {
        // Note: repeat-previous reuses one buffer; duplicate buffers must be cloned
        const buffer = moved.has(frame.buffer.buffer as ArrayBuffer) ? Buffer.from(frame.buffer) : frame.buffer;
        const sent = frameTransfer(buffer);
        moved.add(sent.transfer);
        frames.push({ index: frame.index, pixels: sent.view });
        transfer.push(sent.transfer);
      }
      parentPort!.postMessage({ ...output, frames }, transfer);
    })
    .catch((error) => {
      parentPort!.postMessage({
        frames: [],
        error: error instanceof Error ? error.message : "Unknown error",
        aborted: true,
        diagnostics: error instanceof Error ? error.stack : undefined,
      });
    });
});
