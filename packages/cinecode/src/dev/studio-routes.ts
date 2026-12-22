import { existsSync, readdirSync, realpathSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, relative, resolve } from "node:path";
import { isPathInside } from "../shared/path-guard.js";
import { encodeWav } from "../audio/muxer.js";
import { frameSvg } from "../formats/svg.js";
import { computeAudioWaveform } from "./server-render.js";
import type { PreviewServerContext } from "./server-types.js";
import { buildNodeMeta, renderNodePdfBuffer, renderNodePdfPageBuffer, resolveNodeAudioBuffer, resolveNodeGlb, sliceAudioBuffer } from "./studio-assets.js";
import { buildNodeSceneState } from "./studio-meta.js";
import { streamStudioExport } from "./stream-export.js";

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

function scanComponentFiles(rootDir: string, sourceDir: string): Array<{ id: string; name: string; category: string; file: string; source: string }> {
  const out: Array<{ id: string; name: string; category: string; file: string; source: string }> = [];
  const base = resolve(rootDir, sourceDir, "components");
  if (!existsSync(base)) return out;
  const realBase = realpathSync(base);
  const walk = (dir: string, cat: string, depth: number): void => {
    if (depth > 4) return;
    let entries: import("node:fs").Dirent[];
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      try {
        if (!isPathInside(realBase, realpathSync(full))) continue;
      } catch {
        continue;
      }
      if (entry.isDirectory()) walk(full, depth === 0 ? entry.name.toLowerCase() : cat, depth + 1);
      else if (/\.(ts|js|mjs)$/.test(entry.name) && !entry.name.endsWith(".d.ts")) {
        const stem = entry.name.slice(0, -extname(entry.name).length);
        const category = cat === "music" || cat === "sounds" ? "audio" : cat;
        out.push({ id: `${category}:${stem}`, name: stem, category, file: relative(rootDir, full).replaceAll("\\", "/"), source: "file" });
      }
    }
  };
  walk(base, "components", 0);
  return out;
}

function listStudioComponents(context: PreviewServerContext): Record<string, unknown> {
  const groups: Record<string, Array<{ id: string; name: string; category: string; file?: string; source: string }>> = {
    characters: [],
    effects: [],
    audio: [],
    motions: [],
    components: [],
  };
  const seen = new Set<string>();
  const add = (cat: string, item: { id: string; name: string; file?: string; source: string }): void => {
    const bucket = cat in groups ? cat : "components";
    const key = `${bucket}:${item.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    groups[bucket]!.push({ ...item, category: bucket });
  };
  const manifest = context.projectSnapshot?.manifest as Record<string, unknown> | undefined;
  for (const [mKey, cat] of [["characters", "characters"], ["effects", "effects"], ["motions", "motions"], ["audio", "audio"]] as const) {
    const list = manifest?.[mKey];
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      const rec = entry as { id?: string; name?: string; file?: string };
      const id = rec.id ?? rec.name;
      if (id) add(cat, { id, name: rec.name ?? id, ...(rec.file ? { file: rec.file } : {}), source: "manifest" });
    }
  }
  const sourceDir = context.options.config.project?.sourceDir ?? context.options.config.sourceDir ?? "./src";
  for (const item of scanComponentFiles(context.options.rootDir, sourceDir)) add(item.category, item);
  return {
    characters: groups.characters,
    effects: groups.effects,
    audio: groups.audio,
    motions: groups.motions,
    components: groups.components,
  };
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
      effectsMode: context.effectsMode ?? "auto",
      nodes: context.graph.nodes,
    });
    return true;
  }

  if (pathname === "/api/studio/components" && (method === "GET" || method === "HEAD")) {
    sendJson(res, method, 200, listStudioComponents(context));
    return true;
  }

  if (pathname === "/api/studio/export/stream" && (method === "GET" || method === "HEAD")) {
    const abortController = new AbortController();
    const onClose = (): void => {
      if (!res.writableFinished) abortController.abort();
    };
    if (typeof res.once === "function") res.once("close", onClose);
    try {
      const result = await streamStudioExport(context, url, abortController.signal);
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
      const status = code === "CC3007" ? 404 : code === "CC1008" || code === "CC1012" ? 400 : 500;
      if (!res.headersSent) {
        sendJson(res, method, status, { code, error: err instanceof Error ? err.message : String(err) });
      }
    } finally {
      if (typeof res.off === "function") res.off("close", onClose);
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
    const frameParam = url.searchParams.get("frame");
    const frame = frameParam !== null && Number.isFinite(Number(frameParam)) ? Math.max(0, Math.floor(Number(frameParam))) : 0;
    const useWorker = Boolean(context.hmrEngine?.hasWorker() && !context.overrideComposition);

    if (action === "meta") {
      sendJson(res, method, 200, await buildNodeMeta(context, node, frame));
      return true;
    }
    if (action === "audio.wav") {
      const startParam = url.searchParams.get("start");
      const durParam = url.searchParams.get("duration");
      const startSec = startParam !== null ? Number(startParam) : undefined;
      const durSec = durParam !== null ? Number(durParam) : undefined;
      if (useWorker) {
        const asset = await context.hmrEngine!.requestAsset({ nodeId: node.id, asset: "audio", frame, startSec, durSec });
        sendBinary(res, method, 200, asset.contentType ?? "audio/wav", asset.buffer ?? Buffer.alloc(0));
        return true;
      }
      const full = await resolveNodeAudioBuffer(context, node);
      const sliced = sliceAudioBuffer(full, startSec, durSec);
      sendBinary(res, method, 200, "audio/wav", encodeWav(sliced, 16));
      return true;
    }
    if (action === "waveform") {
      const bucketsParam = url.searchParams.get("buckets");
      const buckets = bucketsParam !== null ? Number(bucketsParam) : 128;
      const safeBuckets = Number.isFinite(buckets) ? buckets : 128;
      if (useWorker) {
        const asset = await context.hmrEngine!.requestAsset({ nodeId: node.id, asset: "waveform", frame, buckets: safeBuckets });
        sendJson(res, method, 200, asset.json);
        return true;
      }
      const full = await resolveNodeAudioBuffer(context, node);
      sendJson(res, method, 200, computeAudioWaveform(full, safeBuckets));
      return true;
    }
    if (action === "scene.glb") {
      if (useWorker) {
        try {
          const asset = await context.hmrEngine!.requestAsset({ nodeId: node.id, asset: "glb", frame });
          sendBinary(res, method, 200, asset.contentType ?? "model/gltf-binary", asset.buffer ?? Buffer.alloc(0));
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          const status = msg.includes("contains no 3D scene") ? 404 : 500;
          sendJson(res, method, status, { code: status === 404 ? "CC3007" : "CC4001", error: msg });
        }
        return true;
      }
      const glb = await resolveNodeGlb(context, node);
      if (!glb) {
        sendJson(res, method, 404, { code: "CC3007", error: `Node '${node.id}' contains no 3D scene.` });
        return true;
      }
      sendBinary(res, method, 200, "model/gltf-binary", glb);
      return true;
    }
    if (action === "scene-state") {
      if (useWorker) {
        try {
          const asset = await context.hmrEngine!.requestAsset({ nodeId: node.id, asset: "scene-state", frame });
          sendJson(res, method, 200, asset.json);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          const status = msg.includes("no 3D composition") ? 400 : 500;
          sendJson(res, method, status, { code: status === 400 ? "CC1008" : "CC4001", error: msg });
        }
        return true;
      }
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
      if (useWorker) {
        try {
          const asset = await context.hmrEngine!.requestAsset({ nodeId: node.id, asset: "pdf-page", frame: pageIndex, pageIndex });
          res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "no-store", ...(asset.headers ?? {}) });
          if (method === "HEAD") res.end();
          else res.end(asset.buffer ?? Buffer.alloc(0));
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          sendJson(res, method, msg.includes("unavailable") ? 404 : 500, { code: "CC3007", error: msg });
        }
        return true;
      }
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
      if (useWorker) {
        const asset = await context.hmrEngine!.requestAsset({ nodeId: node.id, asset: "svg", frame });
        sendBinary(res, method, 200, asset.contentType ?? "image/svg+xml; charset=utf-8", asset.text ?? "");
        return true;
      }
      const comp = await context.resolveComposition(node);
      if (!comp) {
        sendJson(res, method, 400, { code: "CC1008", error: "Node is not a composition." });
        return true;
      }
      sendBinary(res, method, 200, "image/svg+xml; charset=utf-8", frameSvg(comp, frame, { rootDir: context.options.rootDir, mediaDir: context.options.config.mediaDir, sourceDir: context.options.config.sourceDir }));
      return true;
    }
    if (action === "pdf") {
      if (useWorker) {
        const asset = await context.hmrEngine!.requestAsset({ nodeId: node.id, asset: "pdf", frame });
        sendBinary(res, method, 200, asset.contentType ?? "application/pdf", asset.buffer ?? Buffer.alloc(0));
        return true;
      }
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
