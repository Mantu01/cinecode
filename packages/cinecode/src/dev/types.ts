import type { CinecodeConfig, Composition } from "../core/types/index.js";
import type { FrameRenderProfile } from "../renderer/profiler.js";
import type { EffectsPreviewMode } from "../renderer/preview-engine.js";
import type { ManifestProject } from "../manifest/index.js";
import type { StudioCapabilities } from "./capabilities.js";

export type DevServerMode = "dev" | "preview";

export type DevNodeKind =
  | "image"
  | "audio"
  | "video"
  | "text"
  | "shape"
  | "3d"
  | "vector"
  | "document"
  | "data"
  | "scene"
  | "timeline";

export type StudioWorkspaceMode = "timeline" | "anime-2d" | "3d" | "graphic" | "document" | "audio" | "dataviz";

export interface DevNode {
  readonly id: string;
  readonly kind: DevNodeKind;
  readonly manifestKind?: "image" | "audio" | "scene" | "timeline";
  readonly primaryMode?: StudioWorkspaceMode;
  readonly capabilities?: StudioCapabilities;
  readonly file: string;
  readonly name: string;
}

export interface HmrRecycleInfo {
  readonly swapCount: number;
  readonly maxHmrRevisions: number;
  readonly recycledAt: number;
  readonly rssBytes: number;
}

export interface DevServerOptions {
  readonly config: CinecodeConfig;
  readonly project: ManifestProject;
  readonly rootDir: string;
  readonly port: number;
  readonly host: string;
  readonly hmr: boolean;
  readonly allowNetwork?: boolean;
  readonly configPath: string;
  readonly mode?: DevServerMode;
  readonly readOnly?: boolean;
  readonly memoryBudgetMb?: number;
  readonly overrideComposition?: Composition;
  readonly effectsMode?: EffectsPreviewMode;
  readonly maxHmrRevisions?: number;
  readonly onHmrRecycle?: (info: HmrRecycleInfo) => void;
  readonly quiet?: boolean;
  readonly json?: boolean;
  readonly events?: boolean;
  readonly noColor?: boolean;
  readonly startupError?: unknown;
}

/** Resolves whether PreviewHost must forbid all disk writes inside the project tree. */
export function resolveDevReadOnly(_options: Pick<DevServerOptions, "mode" | "readOnly">): boolean {
  // Note: dev and preview are always read-only; the flags stay in the type for call-site clarity
  return true;
}

export interface PreviewFrame {
  readonly buffer: Buffer;
  readonly contentType: string;
  readonly width?: number;
  readonly height?: number;
  readonly frame?: number;
  readonly pass?: "draft" | "final";
  readonly effectsMode?: EffectsPreviewMode;
  readonly renderTimeMs?: number;
  readonly profile?: FrameRenderProfile;
  version?: number;
}
