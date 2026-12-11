import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { encodeWavBuffer } from "../audio/muxer.js";
import { serializeFrameToSvg } from "../svg/serializer.js";
import { computeAudioWaveform } from "./server-render.js";
import type { PreviewServerContext } from "./server-types.js";
import { buildNodeMeta, renderNodePdfBuffer, renderNodePdfPageBuffer, resolveNodeAudioBuffer, resolveNodeGlb, sliceAudioBuffer } from "./studio-assets.js";
import { buildNodeSceneState } from "./studio-meta.js";
import { startStudioExportJob, streamStudioExport, type StudioExportRequest } from "./studio-export.js";

const MAX_POST_BODY_BYTES = 64 * 1024;

function sendJson(res: ServerResponse, method: string, status: number, payload: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  if (method === "HEAD") res.end();
  else res.end(JSON.stringify(payload));
}

function sendBinary(res: ServerResponse, method: string, status: number, contentType: string, body: Buffer | string): void {
  res.writeHead(status, { "Content-Type": contentType, "Cache-Control": "no-store" });
  if (method === "HEAD") res.end();
  else res.end(body);
}

function isValidWriteToken(providedHeader: string | string[] | undefined, expectedToken: string): boolean {
  const raw = Array.isArray(providedHeader) ? providedHeader[0] : providedHeader;
  if (typeof raw !== "string" || raw.length === 0) return false;
  const a = Buffer.from(raw);
  const b = Buffer.from(expectedToken);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_POST_BODY_BYTES) throw new Error("Request body exceeds 64KB limit.");
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  const parsed = JSON.parse(text) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Expected a JSON object body.");
  }
  return parsed as Record<string, unknown>;
}

export async function handleStudioRequest(
  context: PreviewServerContext,
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  method: string,
  decodePath: (value: string) => string,
): Promise<boolean> {
  const pathname = url.pathname;
  if (!pathname.startsWith("/api/studio/")) return false;
  const mode = context.options.mode ?? "preview";
  const readOnly = context.readOnly;

  if (pathname === "/api/studio/capabilities" && (method === "GET" || method === "HEAD")) {
    sendJson(res, method, 200, {
      ...context.graph.capabilities,
      mode,
      readOnly,
      hasWriteToken: !readOnly && Boolean(context.writeToken),
      effectsMode: context.effectsMode ?? "auto",
      nodes: context.graph.nodes,
    });
    return true;
  }

  if (pathname === "/api/studio/export/stream" && (method === "GET" || method === "HEAD")) {
    try {
      const result = await streamStudioExport(context, url);
      res.writeHead(200, {
        "Content-Type": result.contentType,
        "Content-Disposition": `attachment; filename="${result.filename}"`,
        "Content-Length": String(result.buffer.length),
        "Cache-Control": "no-store",
      });
      if (method === "HEAD") res.end();
      else res.end(result.buffer);
    } catch (err: unknown) {
      const code = (err as { code?: string } | null)?.code ?? "CC4002";
      const status = code === "CC3007" ? 404 : code === "CC1008" ? 400 : 500;
      sendJson(res, method, status, { code, error: err instanceof Error ? err.message : String(err) });
    }
    return true;
  }

  if (pathname === "/api/studio/export" && method === "POST") {
    if (readOnly) {
      sendJson(res, method, 405, { code: "CC6001", error: "Server is read-only. Use GET /api/studio/export/stream to download in memory." });
      return true;
    }
    if (!isValidWriteToken(req.headers["x-cinecode-token"], context.writeToken)) {
      sendJson(res, method, 403, { code: "CC6001", error: "Write operation requires a valid X-Cinecode-Token header." });
      return true;
    }
    try {
      const body = await readJsonBody(req);
      const job = startStudioExportJob(context, {
        node: typeof body.node === "string" ? body.node : undefined,
        format: typeof body.format === "string" ? body.format : undefined,
        out: typeof body.out === "string" ? body.out : undefined,
        quality: typeof body.quality === "string" ? body.quality : undefined,
      } satisfies StudioExportRequest);
      sendJson(res, method, 202, { ok: true, ...job });
    } catch (err: unknown) {
      const code = (err as { code?: string } | null)?.code ?? "CC1012";
      const status = code === "CC1003" ? 403 : 400;
      sendJson(res, method, status, { code, error: err instanceof Error ? err.message : String(err) });
    }
    return true;
  }

  const nodeMatch = pathname.match(/^\/api\/studio\/nodes\/([^/]+)\/(meta|audio\.wav|waveform|scene\.glb|scene-state|svg|pdf|pdf-page\/[^/]+)$/);
  if (!nodeMatch || (method !== "GET" && method !== "HEAD")) {
    sendJson(res, method, 404, { code: "CC1014", error: `Unknown studio endpoint: ${pathname}` });
    return true;
  }

  const nodeId = decodePath(nodeMatch[1]!);
  const rawAction = nodeMatch[2]!;
  const action = rawAction.startsWith("pdf-page/") ? "pdf-page" : rawAction;
  const node = context.graph.get(nodeId);
  if (!node) {
    sendJson(res, method, 404, { code: "CC3007", error: `Unknown node: ${nodeId}` });
    return true;
  }

  try {
    if (action === "meta") {
      sendJson(res, method, 200, await buildNodeMeta(context, node));
      return true;
    }
    if (action === "audio.wav") {
      const startParam = url.searchParams.get("start");
      const durParam = url.searchParams.get("duration");
      const startSec = startParam !== null ? Number(startParam) : undefined;
      const durSec = durParam !== null ? Number(durParam) : undefined;
      const full = await resolveNodeAudioBuffer(context, node);
      const sliced = sliceAudioBuffer(full, startSec, durSec);
      sendBinary(res, method, 200, "audio/wav", encodeWavBuffer(sliced, 16));
      return true;
    }
    if (action === "waveform") {
      const bucketsParam = url.searchParams.get("buckets");
      const buckets = bucketsParam !== null ? Number(bucketsParam) : 128;
      const full = await resolveNodeAudioBuffer(context, node);
      sendJson(res, method, 200, computeAudioWaveform(full, Number.isFinite(buckets) ? buckets : 128));
      return true;
    }
    if (action === "scene.glb") {
      const glb = await resolveNodeGlb(context, node);
      if (!glb) {
        sendJson(res, method, 404, { code: "CC3007", error: `Node '${node.id}' contains no 3D scene.` });
        return true;
      }
      sendBinary(res, method, 200, "model/gltf-binary", glb);
      return true;
    }
    const frameParam = url.searchParams.get("frame");
    const frame = frameParam !== null && Number.isFinite(Number(frameParam)) ? Math.max(0, Math.floor(Number(frameParam))) : 0;
    if (action === "scene-state") {
      const sceneState = await buildNodeSceneState(context, node, frame);
      if (!sceneState) {
        sendJson(res, method, 400, { code: "CC1008", error: "Node has no 3D composition scene state." });
        return true;
      }
      sendJson(res, method, 200, sceneState);
      return true;
    }
    if (action === "pdf-page") {
      const pageStr = rawAction.slice("pdf-page/".length);
      if (!/^\d+$/.test(pageStr)) {
        sendJson(res, method, 400, { code: "CC1008", error: `Invalid PDF page index '${pageStr}'.` });
        return true;
      }
      const pageIndex = Number.parseInt(pageStr, 10);
      const rendered = await renderNodePdfPageBuffer(context, node, pageIndex);
      if (!rendered) {
        sendJson(res, method, 404, { code: "CC3007", error: `PDF page ${pageIndex} unavailable for '${node.id}'.` });
        return true;
      }
      res.writeHead(200, {
        "Content-Type": "image/png",
        "Cache-Control": "no-store",
        "X-Cinecode-Page": String(pageIndex),
        "X-Cinecode-Total-Pages": String(rendered.totalPages),
        "X-Cinecode-Width-Pt": String(rendered.width),
        "X-Cinecode-Height-Pt": String(rendered.height),
      });
      if (method === "HEAD") res.end();
      else res.end(rendered.buffer);
      return true;
    }
    if (action === "svg") {
      const comp = await context.resolveComposition(node);
      if (!comp) {
        sendJson(res, method, 400, { code: "CC1008", error: "Node is not a composition." });
        return true;
      }
      sendBinary(res, method, 200, "image/svg+xml; charset=utf-8", serializeFrameToSvg(comp, frame));
      return true;
    }
    if (action === "pdf") {
      const pdf = await renderNodePdfBuffer(context, node, frame);
      if (!pdf) {
        sendJson(res, method, 400, { code: "CC1008", error: "Node is not a composition." });
        return true;
      }
      sendBinary(res, method, 200, "application/pdf", pdf);
      return true;
    }
  } catch (err: unknown) {
    const code = (err as { code?: string } | null)?.code ?? "CC4001";
    sendJson(res, method, 500, { code, error: err instanceof Error ? err.message : String(err) });
  }
  return true;
}
