import { existsSync, statSync } from "node:fs";
import { extname, isAbsolute, resolve } from "node:path";
import { createError, ErrorCode } from "../../errors/index.js";
import { getExtendedMediaType, probeMediaFile, type MediaFileType, type ProbeResult } from "../../media/inspector.js";
import { isPathInside } from "../../media/paths.js";
import type { PreflightContext } from "../gate/preflight.js";
import { runReport } from "../output/run-report.js";
import { mediaDownloadCommand } from "../pipeline/media-download.js";
import { mediaListCommand } from "../pipeline/media-list.js";
import { createProjectResolver, reportResolution } from "../resolve/project-resolver.js";
import { UsageError } from "../shared/usage-error.js";

export interface MediaCommandOptions {
  readonly json?: boolean;
  readonly config?: string;
  readonly root?: string;
  readonly out?: string;
  readonly type?: MediaFileType;
  readonly missing?: boolean;
  readonly only?: string;
  readonly force?: boolean;
  readonly confirm?: boolean;
  readonly allowNetwork?: boolean;
  readonly verbose?: boolean;
  readonly timeoutMs?: number;
}

const VALID_ACTIONS = ["list", "search", "download", "inspect"] as const;
type MediaAction = (typeof VALID_ACTIONS)[number];

interface ParsedMediaArgs {
  readonly action: MediaAction;
  readonly arg?: string;
  readonly options: MediaCommandOptions;
  readonly context?: PreflightContext;
}

function parseMediaArgs(
  actionInput: string | MediaCommandOptions | undefined,
  argOrOptions?: string | MediaCommandOptions,
  optionsOrContext?: MediaCommandOptions | PreflightContext,
  maybeContext?: PreflightContext,
): ParsedMediaArgs {
  const isContext = (v: unknown): v is PreflightContext => Boolean(v && typeof v === "object" && "writeBoundary" in v && "spec" in v);
  const rawAction = typeof actionInput === "string" ? actionInput : "list";
  if (!(VALID_ACTIONS as readonly string[]).includes(rawAction)) {
    throw new UsageError(`Unknown media action '${rawAction}'. Use one of: ${VALID_ACTIONS.join(", ")}.`);
  }
  if (typeof actionInput !== "string") {
    return { action: "list", options: actionInput ?? {}, context: isContext(argOrOptions) ? argOrOptions : undefined };
  }
  if (typeof argOrOptions === "string") {
    return {
      action: rawAction as MediaAction,
      arg: argOrOptions,
      options: (isContext(optionsOrContext) ? {} : (optionsOrContext ?? {})) as MediaCommandOptions,
      context: isContext(optionsOrContext) ? optionsOrContext : maybeContext,
    };
  }
  return { action: rawAction as MediaAction, options: argOrOptions ?? {}, context: isContext(optionsOrContext) ? optionsOrContext : maybeContext };
}

async function resolveInspectFile(fileArg: string, options: MediaCommandOptions, context?: PreflightContext): Promise<string> {
  const baseDir = options.root ? resolve(options.root) : process.cwd();
  const direct = isAbsolute(fileArg) ? resolve(fileArg) : resolve(baseDir, fileArg);
  if (existsSync(direct)) return direct;

  let mediaDir: string | undefined = context?.resolution?.context.roots.media;
  if (!mediaDir) {
    try {
      const resolution = await createProjectResolver({ root: options.root, config: options.config }).resolve();
      mediaDir = resolution.context.roots.media;
    } catch {
      mediaDir = undefined;
    }
  }
  if (mediaDir) {
    const mediaRoot = resolve(mediaDir);
    const candidate = resolve(mediaRoot, fileArg);
    if (!isPathInside(mediaRoot, candidate)) {
      throw createError(ErrorCode.CC1003, {
        key: "file",
        path: fileArg,
        reason: `media inspect path '${fileArg}' escapes media root '${mediaRoot}'`,
      });
    }
    if (existsSync(candidate)) return candidate;
  }
  throw createError(ErrorCode.CC2001, { path: direct });
}

async function runMediaInspect(arg: string | undefined, options: MediaCommandOptions, context?: PreflightContext): Promise<void> {
  const fileArg = arg ?? options.only;
  if (!fileArg) {
    throw new UsageError("Missing file path. Usage: cinecode media inspect <file>");
  }
  const targetPath = await resolveInspectFile(fileArg, options, context);
  const stats = statSync(targetPath);
  const mediaType = getExtendedMediaType(targetPath);
  const ext = extname(targetPath).slice(1).toLowerCase();
  const shouldProbe = (mediaType === "video" || mediaType === "audio" || (mediaType === "image" && ext !== "svg")) && stats.size > 0;
  let metadata: ProbeResult | undefined;
  if (shouldProbe) {
    metadata = await probeMediaFile(targetPath);
  }
  runReport.result({
    action: "inspect",
    file: targetPath,
    type: mediaType,
    size: stats.size,
    exists: true,
    metadata: metadata ?? null,
  });
  if (!runReport.isMachine()) {
    const dims = metadata && metadata.width > 0 ? ` ${metadata.width}x${metadata.height}` : "";
    const dur = metadata && metadata.duration > 0 ? ` ${metadata.duration.toFixed(2)}s` : "";
    runReport.diagnostic(`${targetPath} (${mediaType}, ${stats.size} bytes${dims}${dur})`);
  }
}

async function runMediaSearch(queryInput: string | undefined, options: MediaCommandOptions, context?: PreflightContext): Promise<void> {
  const resolution = context?.resolution ?? await createProjectResolver({ root: options.root, config: options.config }).resolve();
  if (!context?.resolution) {
    reportResolution(resolution, options.verbose === true);
  }
  const query = (queryInput ?? options.only ?? "").trim().toLowerCase();
  const access = await resolution.media();
  const localMatches = access.index.list()
    .filter((entry) => (!options.type || entry.type === options.type) && (!options.missing || !entry.exists))
    .filter((entry) => !query || entry.name.toLowerCase().includes(query) || entry.type.toLowerCase().includes(query))
    .map((entry) => ({
      name: entry.name,
      type: entry.type,
      origin: entry.origin,
      exists: entry.exists,
      size: entry.size,
      referencedBy: entry.referencedBy,
    }));

  const remoteAllowed = options.allowNetwork === true || options.confirm === true;
  const cloudMatches = (resolution.config.cloudMedia ?? [])
    .filter((entry) => {
      const label = (entry.name ?? entry.url).toLowerCase();
      return !query || label.includes(query) || entry.url.toLowerCase().includes(query);
    })
    .map((entry) => ({
      name: entry.name ?? entry.url,
      type: "cloud" as const,
      origin: "cloud" as const,
      url: entry.url,
      sha256: entry.sha256,
    }));

  let remoteSearched = false;
  if (remoteAllowed && cloudMatches.length > 0) {
    remoteSearched = true;
    const timeoutMs = options.timeoutMs ?? 5000;
    for (const item of cloudMatches) {
      try {
        const res = await fetch(item.url, { method: "HEAD", signal: AbortSignal.timeout(timeoutMs) });
        (item as Record<string, unknown>).status = res.status;
        (item as Record<string, unknown>).contentLength = res.headers.get("content-length");
      } catch {
        (item as Record<string, unknown>).status = "unreachable";
      }
    }
  }

  const matches = [...localMatches, ...cloudMatches];
  runReport.result({
    action: "search",
    query,
    total: matches.length,
    matches,
    remoteSearched,
  });
  if (!runReport.isMachine()) {
    if (matches.length === 0) {
      runReport.diagnostic(query ? `No media matches '${query}'.` : "No media entries found.");
    } else {
      for (const m of matches) {
        runReport.diagnostic(`  ${m.name} (${m.type}, ${m.origin})`);
      }
    }
  }
}

export async function mediaCommand(
  actionOrOptions?: string | MediaCommandOptions,
  argOrOptions?: string | MediaCommandOptions,
  optionsOrContext?: MediaCommandOptions | PreflightContext,
  maybeContext?: PreflightContext,
): Promise<void> {
  const parsed = parseMediaArgs(actionOrOptions, argOrOptions, optionsOrContext, maybeContext);
  if (parsed.action === "list") return mediaListCommand(parsed.options, parsed.context);
  if (parsed.action === "download") return mediaDownloadCommand(parsed.options, parsed.context);
  if (parsed.action === "inspect") return runMediaInspect(parsed.arg, parsed.options, parsed.context);
  return runMediaSearch(parsed.arg, parsed.options, parsed.context);
}
