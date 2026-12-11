import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import { render } from "../api/render.js";
import { OUTPUT_FORMATS, type RenderFormat } from "../core/output-formats.js";
import type { QualitySetting } from "../core/types/index.js";
import { createError, ErrorCode } from "../errors/index.js";
import { encodeWavBuffer } from "../audio/muxer.js";
import { isPathInside, isUnsafeWindowsPath, resolveRealPathOrAncestor } from "../media/paths.js";
import { serializeFrameToSvg } from "../svg/serializer.js";
import { PROTOCOL_VERSION } from "./protocol.js";
import type { PreviewImageFormat } from "./server-render.js";
import type { PreviewServerContext } from "./server-types.js";
import { renderNodePdfBuffer, resolveNodeAudioBuffer } from "./studio-assets.js";
export { streamStudioExport, type StreamExportResult } from "./studio-stream-export.js";
import type { DevNode } from "./types.js";

export interface StudioExportRequest {
  readonly node?: string;
  readonly format?: string;
  readonly out?: string;
  readonly quality?: string;
}

export interface StudioExportJobInfo {
  readonly jobId: string;
  readonly node: string;
  readonly format: string;
  readonly outputPath: string;
}

let exportCounter = 0;

function safeExportPath(outputDir: string, requestedOut: string | undefined, nodeId: string, ext: string): string {
  const candidateName = requestedOut && requestedOut.trim().length > 0
    ? requestedOut.trim()
    : `${nodeId}${ext}`;
  if (isUnsafeWindowsPath(candidateName)) {
    throw createError(ErrorCode.CC1003, { key: "out", path: candidateName, reason: "unsafe export path" });
  }
  const target = resolve(outputDir, candidateName);
  const realRoot = resolveRealPathOrAncestor(outputDir);
  const realTarget = resolveRealPathOrAncestor(target);
  if (!isPathInside(realRoot, realTarget)) {
    throw createError(ErrorCode.CC1003, { key: "out", path: candidateName, reason: "export path escapes output directory" });
  }
  return target;
}

function defaultExtensionFor(format: string): string {
  switch (format) {
    case "svg": return ".svg";
    case "wav": return ".wav";
    case "webm-alpha": return ".webm";
    case "prores-alpha":
    case "prores": return ".mov";
    default: return `.${format}`;
  }
}

async function runExportTask(
  context: PreviewServerContext,
  node: DevNode,
  jobId: string,
  format: string,
  outputPath: string,
  quality: QualitySetting,
): Promise<void> {
  mkdirSync(dirname(outputPath), { recursive: true });
  context.broadcast({ type: "export:progress", version: PROTOCOL_VERSION, jobId, current: 0, total: 1 });

  if (format === "svg") {
    const comp = await context.resolveComposition(node);
    if (!comp) throw createError(ErrorCode.CC1008, { format, supported: "scene or timeline" });
    writeFileSync(outputPath, serializeFrameToSvg(comp, 0), "utf8");
    context.broadcast({ type: "export:progress", version: PROTOCOL_VERSION, jobId, current: 1, total: 1 });
    context.broadcast({ type: "export:done", version: PROTOCOL_VERSION, jobId, outputPath, format });
    return;
  }

  if (format === "pdf") {
    const pdf = await renderNodePdfBuffer(context, node, 0);
    if (!pdf) throw createError(ErrorCode.CC1008, { format, supported: "scene or timeline" });
    writeFileSync(outputPath, pdf);
    context.broadcast({ type: "export:progress", version: PROTOCOL_VERSION, jobId, current: 1, total: 1 });
    context.broadcast({ type: "export:done", version: PROTOCOL_VERSION, jobId, outputPath, format });
    return;
  }

  if (format === "wav") {
    const audioBuf = await resolveNodeAudioBuffer(context, node);
    writeFileSync(outputPath, encodeWavBuffer(audioBuf, 16));
    context.broadcast({ type: "export:progress", version: PROTOCOL_VERSION, jobId, current: 1, total: 1 });
    context.broadcast({ type: "export:done", version: PROTOCOL_VERSION, jobId, outputPath, format });
    return;
  }

  if (format === "png" || format === "jpg" || format === "jpeg" || format === "webp" || format === "avif") {
    const previewFormat: PreviewImageFormat = format === "jpg" || format === "jpeg" ? "jpeg" : format;
    const frame = await context.producePreview(node, 0, {
      scale: 1,
      effectsMode: "full",
      format: previewFormat,
      overrideComposition: context.overrideComposition,
    });
    writeFileSync(outputPath, frame.buffer);
    context.broadcast({ type: "export:progress", version: PROTOCOL_VERSION, jobId, current: 1, total: 1 });
    context.broadcast({ type: "export:done", version: PROTOCOL_VERSION, jobId, outputPath, format });
    return;
  }

  const isFileMode = !context.projectSnapshot.hasManifest && context.options.configPath === "";
  const effectiveKind = node.manifestKind ?? (node.kind === "scene" || node.kind === "timeline" ? node.kind : "timeline");
  const renderJob = await render({
    root: context.options.rootDir,
    config: context.options.configPath || undefined,
    ...(isFileMode ? { file: context.projectSnapshot.entryPath } : {}),
    ...(effectiveKind === "scene" ? { scene: node.id } : effectiveKind === "timeline" ? { timeline: node.id } : {}),
    format: format as RenderFormat,
    quality,
    output: outputPath,
    overwrite: true,
    allowInvalid: true,
  });
  await renderJob.promise;
  context.broadcast({ type: "export:progress", version: PROTOCOL_VERSION, jobId, current: 1, total: 1 });
  context.broadcast({ type: "export:done", version: PROTOCOL_VERSION, jobId, outputPath, format });
}

export function startStudioExportJob(
  context: PreviewServerContext,
  request: StudioExportRequest,
): StudioExportJobInfo {
  const node = request.node ? context.graph.get(request.node) : context.graph.nodes[0];
  if (!node) {
    throw createError(ErrorCode.CC3007, {
      kind: "node",
      id: request.node ?? "",
      available: context.graph.nodes.map((n) => n.id).join(", ") || "none",
    });
  }

  const format = (request.format ?? context.options.config.render?.format ?? "mp4").toLowerCase();
  const extraFormats = new Set<string>([...OUTPUT_FORMATS, "svg", "wav"]);
  if (!extraFormats.has(format)) {
    throw createError(ErrorCode.CC1008, { format, supported: [...extraFormats].join(", ") });
  }

  const quality = (request.quality ?? context.options.config.render?.quality ?? "medium") as QualitySetting;
  const outputDir = resolve(context.options.rootDir, context.options.config.outputDir ?? "./output");
  const ext = extname(request.out ?? "") || defaultExtensionFor(format);
  const outputPath = safeExportPath(outputDir, request.out, node.id, ext);
  const jobId = `export-${Date.now()}-${++exportCounter}`;

  void runExportTask(context, node, jobId, format, outputPath, quality).catch((err: unknown) => {
    const code = (err as { code?: string } | null)?.code ?? "CC4002";
    const message = err instanceof Error ? err.message : String(err);
    context.broadcast({ type: "export:error", version: PROTOCOL_VERSION, jobId, code, message });
  });

  return { jobId, node: node.id, format, outputPath };
}
