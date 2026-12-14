import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { render } from "../api/render.js";
import { encodeWavBuffer } from "../audio/muxer.js";
import { resolveBinary } from "../binary/resolver.js";
import type { QualitySetting } from "../core/types/index.js";
import { createError, ErrorCode } from "../errors/index.js";
import { clampResolutionScale } from "../renderer/scale.js";
import { serializeFrameToSvg } from "../svg/serializer.js";
import { PROTOCOL_VERSION } from "./protocol.js";
import type { PreviewImageFormat } from "./server-render.js";
import type { PreviewServerContext } from "./server-types.js";
import { renderNodePdfBuffer, resolveNodeAudioBuffer, resolveNodeGlb, sliceAudioBuffer } from "./studio-assets.js";
import { buildRichNodeMeta, type SerializedDataVizSeries } from "./studio-meta.js";

export interface StreamExportResult {
  readonly filename: string;
  readonly contentType: string;
  readonly buffer: Buffer;
}

const STREAM_FORMATS = new Set([
  "png",
  "jpg",
  "jpeg",
  "webp",
  "avif",
  "svg",
  "pdf",
  "glb",
  "wav",
  "mp3",
  "flac",
  "csv",
  "json",
  "mp4",
]);

function safeDownloadName(nodeId: string, ext: string): string {
  const safeBase = nodeId.replace(/[^a-zA-Z0-9._-]/g, "_") || "cinecode-export";
  return `${safeBase}.${ext}`;
}

function qualityScore(qualityParam: string | null): number {
  if (!qualityParam) return 88;
  const num = Number(qualityParam);
  if (Number.isFinite(num)) return Math.max(1, Math.min(100, Math.round(num)));
  switch (qualityParam.toLowerCase()) {
    case "draft": return 55;
    case "preview": return 70;
    case "medium": return 85;
    case "high": return 92;
    case "final":
    case "lossless": return 100;
    default: return 85;
  }
}

function qualityPreset(qualityParam: string | null): QualitySetting {
  const lower = (qualityParam ?? "medium").toLowerCase();
  if (lower === "draft" || lower === "preview" || lower === "medium" || lower === "high" || lower === "final" || lower === "lossless" || lower === "low") {
    return lower;
  }
  return "medium";
}

function transcodeWavPipe(ffmpegPath: string, wavBuffer: Buffer, format: "mp3" | "flac"): Promise<Buffer> {
  return new Promise((resolvePromise, rejectPromise) => {
    const codec = format === "mp3" ? "libmp3lame" : "flac";
    const child = spawn(ffmpegPath, [
      "-hide_banner",
      "-loglevel", "error",
      "-f", "wav",
      "-i", "pipe:0",
      "-c:a", codec,
      "-f", format,
      "pipe:1",
    ], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });

    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    child.stdout.on("data", (c: Buffer) => outChunks.push(c));
    child.stderr.on("data", (c: Buffer) => errChunks.push(c));
    child.on("error", (err) => rejectPromise(err));
    child.on("close", (code) => {
      if (code === 0) resolvePromise(Buffer.concat(outChunks));
      else rejectPromise(createError(ErrorCode.CC4002, {
        reason: `Audio stream transcode (${format}) failed: ${Buffer.concat(errChunks).toString("utf8").trim() || `exit ${code}`}`,
      }));
    });
    child.stdin.end(wavBuffer);
  });
}

/** Renders a requested node artifact purely in RAM or OS tmpdir with zero project writes. */
export async function streamStudioExport(
  context: PreviewServerContext,
  url: URL,
  signal?: AbortSignal,
): Promise<StreamExportResult> {
  const jobId = url.searchParams.get("jobId") || `stream-${Date.now().toString(36)}`;
  const emitProgress = (phase: string, current: number, total: number): void => {
    const safeTotal = Math.max(1, total);
    const percent = Math.max(0, Math.min(100, Math.round((current / safeTotal) * 100)));
    context.broadcast({ type: "export:progress", version: PROTOCOL_VERSION, jobId, phase, current, total: safeTotal, percent });
  };
  const nodeParam = url.searchParams.get("target") ?? url.searchParams.get("node") ?? undefined;
  const node = nodeParam ? context.graph.get(nodeParam) : context.graph.nodes[0];
  if (!node) {
    throw createError(ErrorCode.CC3007, {
      kind: "node",
      id: nodeParam ?? "",
      available: context.graph.nodes.map((n) => n.id).join(", ") || "none",
    });
  }

  const rawFormat = (url.searchParams.get("format") ?? "png").toLowerCase();
  if (!STREAM_FORMATS.has(rawFormat)) {
    throw createError(ErrorCode.CC1008, { format: rawFormat, supported: [...STREAM_FORMATS].join(", ") });
  }

  const frameParam = url.searchParams.get("frame");
  const frame = frameParam !== null && Number.isFinite(Number(frameParam)) ? Math.max(0, Math.floor(Number(frameParam))) : 0;
  const scaleParam = url.searchParams.get("scale");
  const scale = scaleParam !== null && Number.isFinite(Number(scaleParam)) ? clampResolutionScale(Number(scaleParam)) : 1;
  const qualityParam = url.searchParams.get("quality");

  const runWithStatus = async (execute: () => Promise<StreamExportResult>): Promise<StreamExportResult> => {
    emitProgress("preparing", 0, 100);
    try {
      const result = await execute();
      emitProgress("done", 100, 100);
      context.broadcast({ type: "export:done", version: PROTOCOL_VERSION, jobId, outputPath: result.filename });
      return result;
    } catch (err) {
      const code = (err as { code?: string } | null)?.code ?? "CC4002";
      const message = err instanceof Error ? err.message : String(err);
      context.broadcast({ type: "export:error", version: PROTOCOL_VERSION, jobId, code, message });
      throw err;
    }
  };

  return runWithStatus(async () => {
    if (signal?.aborted) {
      throw createError(ErrorCode.CC4003, { reason: "Stream export cancelled by client" });
    }
    if (rawFormat === "png" || rawFormat === "jpg" || rawFormat === "jpeg" || rawFormat === "webp" || rawFormat === "avif") {
      emitProgress("rendering", 50, 100);
      const previewFmt: PreviewImageFormat = rawFormat === "jpg" ? "jpeg" : rawFormat;
      const ext = rawFormat === "jpeg" ? "jpg" : rawFormat;
      const preview = await context.producePreview(node, frame, {
        scale,
        effectsMode: "full",
        format: previewFmt,
        quality: qualityScore(qualityParam),
        overrideComposition: context.overrideComposition,
        abortSignal: signal,
      });
      return {
        filename: safeDownloadName(node.id, ext),
        contentType: preview.contentType,
        buffer: preview.buffer,
      };
    }

    if (rawFormat === "svg") {
      const comp = await context.resolveComposition(node);
      if (!comp) throw createError(ErrorCode.CC1008, { format: rawFormat, supported: "scene or timeline" });
      return {
        filename: safeDownloadName(node.id, "svg"),
        contentType: "image/svg+xml; charset=utf-8",
        buffer: Buffer.from(serializeFrameToSvg(comp, frame, { rootDir: context.options.rootDir, mediaDir: context.options.config.mediaDir, sourceDir: context.options.config.sourceDir }), "utf8"),
      };
    }

    if (rawFormat === "pdf") {
      const pdf = await renderNodePdfBuffer(context, node, frame);
      if (!pdf) throw createError(ErrorCode.CC1008, { format: rawFormat, supported: "scene or timeline" });
      return {
        filename: safeDownloadName(node.id, "pdf"),
        contentType: "application/pdf",
        buffer: pdf,
      };
    }

    if (rawFormat === "glb") {
      const glb = await resolveNodeGlb(context, node);
      if (!glb) throw createError(ErrorCode.CC3007, { kind: "3d-node", id: node.id, available: "3D composition node" });
      return {
        filename: safeDownloadName(node.id, "glb"),
        contentType: "model/gltf-binary",
        buffer: glb,
      };
    }

    if (rawFormat === "csv" || rawFormat === "json") {
      const meta = await buildRichNodeMeta(context, node);
      const dvList = (meta.dataVizSeries ?? []) as readonly SerializedDataVizSeries[];
      if (rawFormat === "json") {
        const payload = dvList.length > 0 ? dvList : (meta.tracks ?? []);
        return {
          filename: safeDownloadName(node.id, "json"),
          contentType: "application/json; charset=utf-8",
          buffer: Buffer.from(JSON.stringify(payload, null, 2) + "\n", "utf8"),
        };
      }
      const esc = (v: unknown): string => {
        const s = String(v ?? "");
        return /[,"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const lines: string[] = [];
      if (dvList.length > 0) {
        lines.push("chart,chartType,label,value,unit,start,duration");
        for (const dv of dvList) {
          const vals = dv.series[0]?.values ?? [];
          for (let i = 0; i < dv.labels.length; i += 1) {
            lines.push([dv.name, dv.chartType, dv.labels[i], vals[i] ?? 0, dv.unit, dv.start, dv.duration].map(esc).join(","));
          }
        }
      } else {
        lines.push("track,id,type,start,duration");
        const tracks = (meta.tracks ?? []) as Array<{ name?: string; id?: string; clips?: Array<Record<string, unknown>> }>;
        for (const tr of tracks) {
          for (const c of tr.clips ?? []) {
            lines.push([tr.name ?? tr.id, c.id ?? c.name, c.type, c.start ?? 0, c.duration ?? ""].map(esc).join(","));
          }
        }
      }
      return {
        filename: safeDownloadName(node.id, "csv"),
        contentType: "text/csv; charset=utf-8",
        buffer: Buffer.from(lines.join("\n") + "\n", "utf8"),
      };
    }

    if (rawFormat === "wav" || rawFormat === "mp3" || rawFormat === "flac") {
      const startParam = url.searchParams.get("start");
      const durParam = url.searchParams.get("duration");
      const startSec = startParam !== null && Number.isFinite(Number(startParam)) ? Number(startParam) : undefined;
      const durSec = durParam !== null && Number.isFinite(Number(durParam)) ? Number(durParam) : undefined;
      const fullAudio = await resolveNodeAudioBuffer(context, node);
      const sliced = sliceAudioBuffer(fullAudio, startSec, durSec);
      const wavBuf = encodeWavBuffer(sliced, 16);
      if (rawFormat === "wav") {
        return { filename: safeDownloadName(node.id, "wav"), contentType: "audio/wav", buffer: wavBuf };
      }
      const ffmpeg = resolveBinary("ffmpeg", { ...context.options.config, root: context.options.rootDir });
      const encoded = await transcodeWavPipe(ffmpeg.path, wavBuf, rawFormat);
      return {
        filename: safeDownloadName(node.id, rawFormat),
        contentType: rawFormat === "mp3" ? "audio/mpeg" : "audio/flac",
        buffer: encoded,
      };
    }

    // Note: mp4 streams through an ephemeral OS tmpdir cleaned in finally so project tree stays 0-write
    const scratchDir = mkdtempSync(join(tmpdir(), `cinecode-ro-stream-${process.pid}-`));
    try {
      const tmpOut = join(scratchDir, "stream.mp4");
      const tmpCache = join(scratchDir, "cache");
      const isFileMode = !context.projectSnapshot.hasManifest && context.options.configPath === "";
      const effectiveKind = node.manifestKind ?? (node.kind === "scene" || node.kind === "timeline" ? node.kind : "timeline");
      const job = await render({
        root: context.options.rootDir,
        config: context.options.configPath || undefined,
        ...(isFileMode ? { file: context.projectSnapshot.entryPath } : {}),
        ...(effectiveKind === "scene" ? { scene: node.id } : effectiveKind === "timeline" ? { timeline: node.id } : {}),
        format: "mp4",
        quality: qualityPreset(qualityParam),
        output: tmpOut,
        cacheDir: tmpCache,
        noCache: true,
        overwrite: true,
        allowInvalid: true,
      });
      const onProgress = (ev: { stage?: string; percent?: number; completed?: number; total?: number }) => {
        const pct = Math.max(0, Math.min(100, Math.round(ev.percent ?? 0)));
        emitProgress(ev.stage ?? "rendering", ev.completed ?? pct, ev.total ?? 100);
      };
      const onAbort = () => {
        void job.cancel();
      };
      job.on("progress", onProgress);
      signal?.addEventListener("abort", onAbort, { once: true });
      try {
        await job.promise;
      } finally {
        job.off("progress", onProgress);
        signal?.removeEventListener("abort", onAbort);
      }
      return {
        filename: safeDownloadName(node.id, "mp4"),
        contentType: "video/mp4",
        buffer: readFileSync(tmpOut),
      };
    } finally {
      rmSync(scratchDir, { recursive: true, force: true });
    }
  });
}
