import type { WsClient } from "./transport.js";
import type { FrameRenderProfile } from "../renderer/profiler.js";
import type { EffectsPreviewMode, PreviewCameraState } from "../renderer/preview-engine.js";
import type { ResolutionScale } from "../renderer/scale.js";
import type { DevNode, DevServerOptions, PreviewFrame } from "./types.js";
import type { ModuleGraph } from "./module-graph.js";
import type { ManifestProject } from "../manifest/index.js";
import type { CheckReport } from "../cli/gate/check.js";
import type { HmrEngine } from "./hmr/engine.js";
import type { FramePass, ServerStatusMessage } from "./protocol.js";
import type { ServerPreviewOptions } from "./server-render.js";

export interface SessionCachedFrame {
  readonly buffer: Buffer;
  readonly width: number;
  readonly height: number;
  readonly frame: number;
  readonly scale: ResolutionScale;
  readonly pass?: FramePass;
  readonly effectsMode?: EffectsPreviewMode;
  readonly format?: "png" | "jpeg" | "webp";
  readonly renderTimeMs?: number;
  readonly profile?: FrameRenderProfile;
}

export interface MutableLayerState {
  readonly hiddenTrackIds: Set<string>;
  readonly soloTrackIds: Set<string>;
  readonly mutedTrackIds: Set<string>;
  readonly hiddenClipIds: Set<string>;
}

export interface SessionTransportState {
  playing: boolean;
  fps: number;
  loop: boolean;
}

export interface FrameRequestOptions {
  readonly interactive?: boolean;
  readonly pass?: FramePass;
  readonly requestSeq?: number;
}

export interface PendingFrameRequest {
  frame: number;
  scale?: ResolutionScale;
  generation: number;
  requestSeq?: number;
  interactive?: boolean;
  pass?: FramePass;
}

export interface EphemeralSessionOverrides {
  seedOffset?: number;
  audioBus?: Record<string, number>;
  cadenceHold?: 1 | 2 | 3;
  onionSkin?: import("./hmr/worker-types.js").PreviewOnionSkinConfig;
}

export interface ClientSession {
  readonly client: WsClient;
  selectedNodeId: string;
  isRendering: boolean;
  pendingFrame: PendingFrameRequest | null;
  camera?: PreviewCameraState;
  currentFrame: number;
  generation: number;
  requestSeq?: number;
  serverSeq?: number;
  idleRefineTimer?: ReturnType<typeof setTimeout> | null;
  effectsMode?: EffectsPreviewMode;
  layerState?: MutableLayerState;
  transport?: SessionTransportState;
  ephemeralOverrides?: EphemeralSessionOverrides;
  activeRenderAbort?: AbortController | null;
  readonly frameCache: Map<string, SessionCachedFrame>;
  cacheBytes: number;
}

export interface PreviewServerContext {
  readonly options: DevServerOptions;
  emitTerminal?: (kind: "hmr" | "type" | "render" | "error" | "fixed" | "recycle" | "watch" | "export", message: string, overlay?: import("./hmr/overlay.js").ErrorOverlayPayload) => void;
  setOptions: (opts: DevServerOptions) => void;
  graph: ModuleGraph;
  projectSnapshot: ManifestProject;
  setProjectSnapshot: (p: ManifestProject) => void;
  readonly previews: Map<string, PreviewFrame>;
  readonly previewLru: Map<string, PreviewFrame>;
  readonly sessions: Map<number, ClientSession>;
  readonly validationCache: Map<string, CheckReport>;
  airDocument?: import("../ir/schema.js").AirDocument;
  overrideComposition?: import("../core/types/index.js").Composition;
  setOverrideComposition?: (comp?: import("../core/types/index.js").Composition) => void;
  readonly hmrEngine?: HmrEngine;
  scale: ResolutionScale;
  setScale: (scale: ResolutionScale) => void;
  effectsMode?: EffectsPreviewMode;
  setEffectsMode?: (mode: EffectsPreviewMode) => void;
  cachePreview: (key: string, preview: PreviewFrame) => PreviewFrame;
  producePreview: (
    node: DevNode,
    frame: number,
    scaleOrOptions?: ResolutionScale | ServerPreviewOptions,
    camera?: PreviewCameraState,
  ) => Promise<PreviewFrame>;
  resolveComposition: (node: DevNode) => Promise<import("../core/types/index.js").Composition | null>;
  validate: () => Promise<CheckReport>;
  requestFrame: (
    session: ClientSession,
    frame: number,
    requestedScale?: ResolutionScale,
    requestOptions?: FrameRequestOptions,
  ) => void;
  send: (client: WsClient, message: unknown) => void;
  broadcast: (message: unknown) => void;
  reject: (client: WsClient, code: string, type: string, message: string) => void;
  getStatus: (session?: ClientSession) => ServerStatusMessage;
  rebuildCaches: () => Promise<void>;
  startWatcher: () => void;
  readonly readOnly: boolean;
  readonly boundPort?: number;
  readonly graphRevision?: number;
  readonly memoryCache?: import("./memory-cache-backend.js").MemoryCacheBackend;
  readonly pooledEngines?: Map<string, { readonly revision: number; readonly engine: import("../renderer/preview-engine.js").PreviewEngine }>;
}
