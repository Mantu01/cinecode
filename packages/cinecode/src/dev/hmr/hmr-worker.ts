import { isMainThread, parentPort, workerData } from "node:worker_threads";
import { resolve } from "node:path";
import { ensureUnifiedModuleHook } from "../../loader/index.js";
import { type WorkerRpcRequest, type WorkerRpcResponse } from "./worker-types.js";
import {
  createInitialWorkerState,
  disposeWorkerState,
  handleWorkerAsset,
  handleWorkerChanges,
  handleWorkerCompositionMeta,
  handleWorkerInit,
  handleWorkerNodeMeta,
  handleWorkerRender,
} from "./worker-handlers.js";

const bootData = (workerData ?? {}) as { readonly rootDir?: string; readonly mediaDir?: string; readonly readOnly?: boolean };
const state = createInitialWorkerState();
if (bootData.rootDir) state.rootDir = resolve(bootData.rootDir);
if (typeof bootData.readOnly === "boolean") state.readOnly = bootData.readOnly;

if (!isMainThread && parentPort) {
  ensureUnifiedModuleHook({
    rootDir: state.rootDir,
    ...(bootData.mediaDir ? { mediaDir: bootData.mediaDir } : {}),
    readOnly: state.readOnly,
  });
  parentPort.on("message", async (req: WorkerRpcRequest) => {
    try {
      if (req.kind === "init") {
        parentPort!.postMessage(await handleWorkerInit(state, req));
      } else if (req.kind === "changes") {
        parentPort!.postMessage(await handleWorkerChanges(state, req));
      } else if (req.kind === "render") {
        await handleWorkerRender(state, parentPort!, req);
      } else if (req.kind === "abort") {
        state.activeAborts.get(req.requestSeq)?.abort();
      } else if (req.kind === "compositionMeta") {
        await handleWorkerCompositionMeta(state, parentPort!, req);
      } else if (req.kind === "nodeMeta") {
        await handleWorkerNodeMeta(state, parentPort!, req);
      } else if (req.kind === "asset") {
        await handleWorkerAsset(state, parentPort!, req);
      } else if (req.kind === "stats") {
        const mem = process.memoryUsage();
        parentPort!.postMessage({ id: req.id, kind: "stats", rssBytes: mem.rss, heapUsed: mem.heapUsed, graphRevision: state.graphRevision, pooledEngineCount: state.pooledEngines.size } satisfies WorkerRpcResponse);
      } else if (req.kind === "dispose") {
        await disposeWorkerState(state);
        parentPort!.postMessage({ id: req.id, kind: "ack", ok: true } satisfies WorkerRpcResponse);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (req.kind === "render") {
        parentPort!.postMessage({ id: req.id, kind: "render", ok: false, error: { code: "CC4001", message: msg } } satisfies WorkerRpcResponse);
      } else if (req.kind === "nodeMeta") {
        parentPort!.postMessage({ id: req.id, kind: "nodeMeta", ok: false, error: msg } satisfies WorkerRpcResponse);
      } else if (req.kind === "asset") {
        parentPort!.postMessage({ id: req.id, kind: "asset", ok: false, error: msg } satisfies WorkerRpcResponse);
      } else {
        parentPort!.postMessage({ id: req.id, kind: "ack", ok: false, error: msg } satisfies WorkerRpcResponse);
      }
    }
  });
}
