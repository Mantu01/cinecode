import type { CinecodeConfig, Composition } from "../../core/types/index.js";
import type { AirDocument } from "../../ir/schema.js";
import type { ManifestProject } from "../../manifest/index.js";
import type { EffectsPreviewMode, PreviewCameraState, PreviewLayerState } from "../../renderer/preview-engine.js";
import type { ResolutionScale } from "../../renderer/engine-types.js";
import type { StudioCapabilities } from "../capabilities.js";
import type { PreviewImageFormat } from "../server-render.js";
import type { DevNode, PreviewFrame } from "../types.js";
import type { ErrorOverlayPayload } from "./overlay.js";

export interface PreviewOnionSkinConfig {
  readonly enabled?: boolean;
  readonly prevFrames?: number;
  readonly nextFrames?: number;
  readonly opacity?: number;
  readonly tintPrev?: string;
  readonly tintNext?: string;
}

export interface SerializedOverlayDiagnostic {
  readonly file?: string;
  readonly line?: number;
  readonly column?: number;
  readonly code: string;
  readonly message: string;
  readonly fixHint: string;
  readonly docs?: string;
  readonly codeFrame?: string;
  readonly stack?: string;
  readonly source?: string;
  readonly recoverable?: boolean;
  readonly timestamp?: number;
}

export type WorkerRpcRequest =
  | {
      readonly id: number;
      readonly kind: "init";
      readonly rootDir: string;
      readonly configPath: string;
      readonly readOnly: boolean;
      readonly memoryBudgetMb: number;
      readonly mediaDir?: string;
      readonly sourceDir?: string;
      readonly effectsMode?: EffectsPreviewMode;
      readonly entryFile?: string;
      readonly overrideComposition?: Composition;
      readonly prewarm?: boolean;
    }
  | {
      readonly id: number;
      readonly kind: "changes";
      readonly files: readonly string[];
      readonly mediaFiles?: readonly string[];
      readonly pluginFiles?: readonly string[];
      readonly sourceFiles?: readonly string[];
      readonly configFiles?: readonly string[];
    }
  | {
      readonly id: number;
      readonly kind: "render";
      readonly nodeId: string;
      readonly frame: number;
      readonly scale: ResolutionScale;
      readonly camera?: PreviewCameraState;
      readonly effectsMode: EffectsPreviewMode;
      readonly layerState?: PreviewLayerState;
      readonly format: PreviewImageFormat;
      readonly quality: number;
      readonly seed: number;
      readonly requestSeq?: number;
      readonly onionSkin?: PreviewOnionSkinConfig;
    }
  | {
      readonly id: number;
      readonly kind: "abort";
      readonly requestSeq: number;
    }
  | {
      readonly id: number;
      readonly kind: "compositionMeta";
      readonly nodeId: string;
    }
  | {
      readonly id: number;
      readonly kind: "nodeMeta";
      readonly nodeId: string;
      readonly frame?: number;
    }
  | {
      readonly id: number;
      readonly kind: "asset";
      readonly nodeId: string;
      readonly asset: "audio" | "svg" | "pdf" | "pdf-page" | "glb" | "waveform" | "scene-state";
      readonly frame: number;
      readonly startSec?: number;
      readonly durSec?: number;
      readonly pageIndex?: number;
      readonly buckets?: number;
    }
  | {
      readonly id: number;
      readonly kind: "stats";
    }
  | {
      readonly id: number;
      readonly kind: "dispose";
    };

export interface WorkerSnapshotPayload {
  readonly ok: boolean;
  readonly valid: boolean;
  readonly rootDir: string;
  readonly configPath: string;
  readonly config: CinecodeConfig;
  readonly project: ManifestProject;
  readonly nodes: readonly DevNode[];
  readonly capabilities: StudioCapabilities;
  readonly compositionsMeta: ReadonlyArray<readonly [string, Composition]>;
  readonly airDocument?: AirDocument;
  readonly virtualMediaDts?: string;
  readonly affectedNodeIds: readonly string[];
  readonly reloadedPlugins: readonly string[];
  readonly graphRevision: number;
  readonly rssBytes: number;
  readonly overlay?: ErrorOverlayPayload;
}

export type WorkerRpcResponse =
  | { readonly id: number; readonly kind: "init"; readonly snapshot: WorkerSnapshotPayload }
  | { readonly id: number; readonly kind: "changes"; readonly snapshot: WorkerSnapshotPayload }
  | {
      readonly id: number;
      readonly kind: "render";
      readonly ok: boolean;
      readonly frame?: PreviewFrame;
      readonly arrayBuffer?: ArrayBuffer;
      readonly error?: { readonly code: string; readonly message: string; readonly overlay?: ErrorOverlayPayload };
    }
  | { readonly id: number; readonly kind: "compositionMeta"; readonly composition: Composition | null }
  | {
      readonly id: number;
      readonly kind: "nodeMeta";
      readonly ok: boolean;
      readonly meta?: Record<string, unknown>;
      readonly error?: string;
    }
  | {
      readonly id: number;
      readonly kind: "asset";
      readonly ok: boolean;
      readonly data?: ArrayBuffer;
      readonly contentType?: string;
      readonly text?: string;
      readonly json?: unknown;
      readonly headers?: Readonly<Record<string, string>>;
      readonly error?: string;
    }
  | {
      readonly id: number;
      readonly kind: "stats";
      readonly rssBytes: number;
      readonly heapUsed: number;
      readonly graphRevision: number;
      readonly pooledEngineCount: number;
    }
  | { readonly id: number; readonly kind: "ack"; readonly ok: boolean; readonly error?: string };

function stripFunctions(value: unknown, seen = new WeakSet<object>()): unknown {
  if (typeof value === "function" || typeof value === "symbol") return undefined;
  if (value === null || typeof value !== "object") return value;
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer || value instanceof Date || value instanceof RegExp) return value;
  if (seen.has(value)) return undefined;
  seen.add(value);
  if (value instanceof Map) {
    const out = new Map();
    for (const [k, v] of value.entries()) {
      const ck = stripFunctions(k, seen);
      const cv = stripFunctions(v, seen);
      if (ck !== undefined && cv !== undefined) out.set(ck, cv);
    }
    return out;
  }
  if (value instanceof Set) {
    const out = new Set();
    for (const item of value.values()) {
      const cleaned = stripFunctions(item, seen);
      if (cleaned !== undefined) out.add(cleaned);
    }
    return out;
  }
  if (Array.isArray(value)) return value.map((item) => stripFunctions(item, seen));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const cleaned = stripFunctions(v, seen);
    if (cleaned !== undefined) out[k] = cleaned;
  }
  return out;
}

/** Strips JS functions/closures from a Composition so it safely crosses Worker postMessage. */
export function sanitizeCompositionForTransfer(comp: Composition): Composition {
  return stripFunctions(comp) as Composition;
}

/** Strips uncloneable callbacks/Maps from a ManifestProject before posting over Worker IPC. */
export function sanitizeProjectForTransfer(project: ManifestProject): ManifestProject {
  const copy = { ...(project as ManifestProject & { moduleCache?: unknown }) };
  delete copy.moduleCache;
  return stripFunctions(copy) as ManifestProject;
}
