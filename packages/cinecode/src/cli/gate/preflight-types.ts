import path from "node:path";
import type { CinecodeConfig, Composition } from "../../core/types/index.js";
import { createError, ErrorCode } from "../../errors/index.js";
import type { ConfigFieldTrace } from "../../config/schema.js";
import { containsPath, type ProjectRoots, type RootKey } from "../../config/roots.js";
import type { ManifestProject } from "../../manifest/index.js";
import type { CommandSpec } from "../registry/types.js";
import type { Reporter } from "../output/reporter.js";
import type { ProjectResolution, ProjectResolver } from "../resolve/project-resolver.js";

export type PreflightStage =
  | "runtimeGuard"
  | "parse"
  | "projectResolution"
  | "configLoad"
  | "manifestLoad"
  | "capabilityCheck"
  | "selectionExpansion"
  | "resourcePlan"
  | "consent"
  | "execute"
  | "report";

export interface ResolvedTarget {
  readonly id: string;
  readonly kind: "timeline" | "scene" | "file" | "composition";
  readonly name?: string;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly duration: number;
  readonly composition?: Composition;
  readonly entry?: unknown;
  readonly format?: string;
  readonly codec?: string;
  readonly quality?: string;
  readonly outputPath?: string;
}

export interface PreflightContext {
  readonly mode: "project" | "file" | "none";
  readonly root: string;
  readonly configPath: string;
  readonly manifestPath?: string;
  readonly config: CinecodeConfig;
  readonly explicit: ReadonlySet<string>;
  readonly trace?: ReadonlyMap<string, ConfigFieldTrace>;
  readonly roots: ProjectRoots;
  readonly rootsWritability: Record<RootKey, boolean>;
  readonly manifest: ManifestProject | null;
  readonly targets: readonly ResolvedTarget[];
  readonly options: Readonly<Record<string, unknown>>;
  readonly spec: CommandSpec;
  readonly dryRun: boolean;
  readonly writeBoundary: {
    readonly outputRoot: string;
    readonly cacheRoot: string;
    readonly escapes: readonly string[];
  };
  readonly checkWriteBoundary: (targetPath: string) => void;
  readonly reporter: Reporter;
  readonly commandNames: ReadonlySet<string>;
  readonly resolution?: ProjectResolution;
  readonly resolver?: ProjectResolver;
}

export interface SerializablePreflightContext {
  readonly mode: "project" | "file" | "none";
  readonly root: string;
  readonly configPath: string;
  readonly manifestPath?: string;
  readonly roots: ProjectRoots;
  readonly rootsWritability: Record<RootKey, boolean>;
  readonly targets: readonly Omit<ResolvedTarget, "composition">[];
  readonly options: Readonly<Record<string, unknown>>;
  readonly command: string;
}

export function toSerializableContext(ctx: PreflightContext): SerializablePreflightContext {
  return {
    mode: ctx.mode,
    root: ctx.root,
    configPath: ctx.configPath,
    manifestPath: ctx.manifestPath,
    roots: { ...ctx.roots },
    rootsWritability: { ...ctx.rootsWritability },
    targets: ctx.targets.map(({ composition: _comp, ...rest }) => rest),
    options: { ...ctx.options },
    command: ctx.spec.name,
  };
}

/** Check that node runtime satisfies engines requirements (Node >= 22.18.0). */
export function runRuntimeGuardStage(): void {
  const version = process.versions.node;
  const parts = version.split(".").map((p) => Number(p));
  const major = parts[0] ?? 0;
  const minor = parts[1] ?? 0;
  if (major < 22 || (major === 22 && minor < 18)) {
    throw createError(ErrorCode.CC9001, {
      reason: `Node.js >= 22.18.0 is required, current version is ${process.version}`,
    });
  }
}

/** Check that target paths respect write boundaries. */
export function assertWriteBoundary(
  targetPath: string,
  outputRoot: string,
  cacheRoot: string,
  escapes: readonly string[] = [],
  sourceRoot?: string,
): void {
  const resolved = path.resolve(targetPath);

  for (const esc of escapes) {
    const resEsc = path.resolve(esc);
    if (resolved === resEsc || containsPath(resEsc, resolved)) {
      return;
    }
  }

  if (sourceRoot && (resolved === sourceRoot || containsPath(sourceRoot, resolved))) {
    throw createError(ErrorCode.CC1003, {
      key: "outputDir",
      path: resolved,
      reason: `Write boundary violation: cannot write inside source tree: ${resolved}`,
    });
  }

  if (resolved === outputRoot || containsPath(outputRoot, resolved)) return;
  if (resolved === cacheRoot || containsPath(cacheRoot, resolved)) return;

  throw createError(ErrorCode.CC1003, {
    key: "outputDir",
    path: resolved,
    reason: `Write boundary violation: target path '${resolved}' is outside output (${outputRoot}) and cache (${cacheRoot})`,
  });
}
