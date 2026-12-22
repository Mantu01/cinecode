import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, resolve } from "node:path";
import { compositionTotalFrames } from "../core/time/index.js";
import { createError, ErrorCode } from "../errors/index.js";
import { clampResolutionScale } from "../renderer/engine-types.js";
import { isPathInside, isUnsafeWindowsPath, resolveRealPathOrAncestor } from "../media/paths.js";
import { getViewerDocument, getViewerAsset } from "./viewer-assets.js";
import { handleStudioRequest } from "./studio-routes.js";
import type { PreviewServerContext } from "./server-types.js";

const MIME_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".json": "application/json",
};

export function decodePath(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new URIError("Malformed percent-encoding in request path.");
  }
}

import { isAllowedRequestOrigin, isValidServerHostHeader, type HostValidationOptions } from "./origin-security.js";

function isSyntheticMockRequest(req: IncomingMessage): boolean {
  return (req as { socket?: unknown }).socket === undefined && !req.headers.host && !req.headers.origin;
}

export async function bindServerWithRetry(server: Server, host: string, basePort: number): Promise<number> {
  const triedPorts: number[] = [];
  for (let offset = 0; offset < 10; offset += 1) {
    const portToTry = basePort + offset;
    triedPorts.push(portToTry);
    try {
      await new Promise<void>((resolveListen, rejectListen) => {
        const onListen = (): void => { server.off("error", onError); resolveListen(); };
        const onError = (err: unknown): void => { server.off("listening", onListen); rejectListen(err); };
        server.once("listening", onListen);
        server.once("error", onError);
        server.listen(portToTry, host);
      });
      const addr = server.address();
      return addr && typeof addr === "object" ? addr.port : portToTry;
    } catch (err: unknown) {
      if (err && (err as { code?: string }).code === "EADDRINUSE") continue;
      throw err;
    }
  }
  throw createError(
    ErrorCode.CC7004,
    { reason: `Could not bind server: ports ${triedPorts.join(", ")} are in use` },
    { fixHint: "Specify an available port using --port <number>." },
  );
}

export function failServerRequest(res: ServerResponse, error: unknown): void {
  if (res.headersSent) { res.end(); return; }
  const malformed = error instanceof URIError;
  const code = malformed ? "CC1012" : (error as { code?: string } | null)?.code ?? "CC9001";
  const message = error instanceof Error ? error.message : String(error);
  res.writeHead(malformed ? 400 : 500, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ code, error: message }));
}

export async function handleServerRequest(
  context: PreviewServerContext,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const hostPolicy: HostValidationOptions = {
    boundHost: context.options.host,
    boundPort: context.boundPort ?? context.options.port,
    allowNetwork: context.options.allowNetwork === true,
  };
  if (!isSyntheticMockRequest(req)) {
    if (!isValidServerHostHeader(req.headers.host, hostPolicy) || !isAllowedRequestOrigin(req.headers.origin, req.headers.host, hostPolicy)) {
      res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ code: "CC6001", error: "Forbidden Host or Origin header." }));
      return;
    }
  }
  const rawUrl = req.url ?? "/";
  let url: URL;
  try {
    url = new URL(rawUrl, "http://localhost");
  } catch {
    throw new URIError("Malformed request URL.");
  }
  const pathname = url.pathname;
  const method = req.method ?? "GET";
  const mode = context.options.mode ?? "preview";

  if (method !== "GET" && method !== "HEAD") {
    res.writeHead(405, {
      "Allow": "GET, HEAD",
      "Content-Type": "application/json; charset=utf-8",
    });
    res.end(JSON.stringify({
      code: "CC6001",
      error: "Dev and preview servers are read-only. Only GET and HEAD methods are allowed.",
    }));
    return;
  }

  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");

  if (await handleStudioRequest(context, req, res, url, method, decodePath)) {
    return;
  }

  const sendPayload = (status: number, headers: Record<string, string>, body?: Buffer | string): void => {
    res.writeHead(status, headers);
    if (method === "HEAD") {
      res.end();
    } else {
      res.end(body);
    }
  };

  if (pathname === "/persist" || pathname.startsWith("/persist/")) {
    sendPayload(405, {
      "Allow": "GET, HEAD",
      "Content-Type": "application/json; charset=utf-8",
    }, JSON.stringify({
      code: "CC6001",
      error: "Preview server is read-only. Persistence operations are forbidden.",
    }));
    return;
  }

  if (pathname === "/" || pathname === "/index.html") {
    const doc = getViewerDocument();
    sendPayload(200, doc.headers, doc.html);
    return;
  }

  if (pathname.startsWith("/assets/")) {
    const filename = pathname.slice("/assets/".length);
    const asset = getViewerAsset(filename);
    if (!asset) {
      sendPayload(404, { "Content-Type": "application/json" }, JSON.stringify({ error: "Asset not found" }));
      return;
    }
    sendPayload(200, { "Content-Type": asset.contentType, "Cache-Control": "no-cache" }, asset.content);
    return;
  }

  if (pathname === "/health" || pathname === "/api/health") {
    const payload = JSON.stringify({
      status: "ok",
      readOnly: context.readOnly,
      mode,
      targets: context.graph.nodes.length,
      scale: context.scale,
      effectsMode: context.effectsMode ?? "auto",
      sessions: context.sessions.size,
      uptime: Math.floor(process.uptime()),
    });
    sendPayload(200, { "Content-Type": "application/json" }, payload);
    return;
  }

  if (pathname === "/nodes" || pathname === "/api/project") {
    sendPayload(200, { "Content-Type": "application/json" }, JSON.stringify(context.graph.nodes));
    return;
  }

  if (pathname.startsWith("/composition/")) {
    const id = decodePath(pathname.slice("/composition/".length));
    const node = context.graph.get(id);
    if (!node) {
      sendPayload(404, { "Content-Type": "application/json" }, JSON.stringify({ error: `Unknown node: ${id}` }));
      return;
    }
    try {
      const composition = await context.resolveComposition(node);
      if (!composition) {
        sendPayload(400, { "Content-Type": "application/json" }, JSON.stringify({ error: "Node is not a composition" }));
        return;
      }
      const frames = Math.max(1, compositionTotalFrames(composition));
      const tracks = composition.rootTimeline.tracks.map((track, index) => ({
        index,
        name: track.name ?? `track-${index}`,
        kind: track.kind ?? "visual",
        clipCount: track.clips.length,
      }));
      sendPayload(200, { "Content-Type": "application/json" }, JSON.stringify({
        name: composition.name,
        width: composition.width,
        height: composition.height,
        fps: composition.fps,
        frames,
        scale: context.scale,
        ...(composition.workArea ? { workArea: composition.workArea } : {}),
        ...(composition.markers ? { markers: composition.markers } : {}),
        clipCount: tracks.reduce((total, track) => total + track.clipCount, 0),
        tracks,
      }));
    } catch (error) {
      sendPayload(500, { "Content-Type": "application/json" }, JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
    }
    return;
  }

  if (pathname.startsWith("/frames/")) {
    const id = decodePath(pathname.slice("/frames/".length));
    const node = context.graph.get(id);
    if (!node) {
      sendPayload(404, { "Content-Type": "application/json" }, JSON.stringify({ error: `Unknown node: ${id}` }));
      return;
    }
    try {
      const composition = await context.resolveComposition(node);
      if (!composition) {
        sendPayload(400, { "Content-Type": "application/json" }, JSON.stringify({ error: "Node is not a composition" }));
        return;
      }
      const frames = Math.max(1, compositionTotalFrames(composition));
      sendPayload(200, { "Content-Type": "application/json" }, JSON.stringify({
        frames,
        fps: composition.fps,
        width: composition.width,
        height: composition.height,
        scale: context.scale,
        ...(composition.workArea ? { workArea: composition.workArea } : {}),
        ...(composition.markers ? { markers: composition.markers } : {}),
      }));
    } catch (error) {
      sendPayload(500, { "Content-Type": "application/json" }, JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
    }
    return;
  }

  if (pathname === "/validate") {
    const report = await context.validate();
    sendPayload(200, { "Content-Type": "application/json" }, JSON.stringify(report));
    return;
  }

  if (pathname.startsWith("/media/")) {
    const mediaRoot = resolve(context.options.rootDir, context.options.config.mediaDir ?? "./media");
    const rel = decodePath(pathname.slice("/media/".length));
    if (isUnsafeWindowsPath(rel)) {
      sendPayload(403, { "Content-Type": "application/json" }, JSON.stringify({ error: "Access denied: unsafe media path" }));
      return;
    }
    const safePath = resolve(mediaRoot, rel);
    const realMediaRoot = resolveRealPathOrAncestor(mediaRoot);
    const realTarget = resolveRealPathOrAncestor(safePath);

    if (!isPathInside(realMediaRoot, realTarget)) {
      sendPayload(403, { "Content-Type": "application/json" }, JSON.stringify({ error: "Access denied: outside media directory" }));
      return;
    }

    if (!existsSync(safePath) || statSync(safePath).isDirectory()) {
      sendPayload(404, { "Content-Type": "application/json" }, JSON.stringify({ error: "Media file not found" }));
      return;
    }

    const ext = extname(safePath).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? "application/octet-stream";
    try {
      const buffer = readFileSync(safePath);
      sendPayload(200, { "Content-Type": contentType, "Cache-Control": "public, max-age=3600" }, buffer);
    } catch (err) {
      sendPayload(500, { "Content-Type": "application/json" }, JSON.stringify({ error: String(err) }));
    }
    return;
  }

  if (pathname.startsWith("/preview/")) {
    const id = decodePath(pathname.slice("/preview/".length));
    const node = context.graph.get(id);
    const requestedVersion = url.searchParams.get("v");
    const currentVersion = context.previews.get(id)?.version;

    if (requestedVersion !== null && currentVersion !== undefined && Number(requestedVersion) !== currentVersion) {
      sendPayload(409, { "Content-Type": "application/json" }, JSON.stringify({ error: "Stale preview version", refresh: true }));
      return;
    }

    const frameParam = url.searchParams.get("frame");
    if (node && frameParam !== null) {
      try {
        const frame = Number.parseInt(frameParam, 10);
        const safeFrame = Number.isFinite(frame) ? Math.max(0, frame) : 0;
        const scaleParam = url.searchParams.get("scale");
        const reqScale = scaleParam ? clampResolutionScale(Number(scaleParam)) : context.scale;
        const formatParam = (url.searchParams.get("format") ?? "png").toLowerCase();
        const safeFormat = formatParam === "jpeg" || formatParam === "jpg" ? "jpeg" : formatParam === "webp" ? "webp" : "png";
        const seedParam = url.searchParams.get("seed");
        const seedVal = seedParam !== null && Number.isFinite(Number(seedParam)) ? Math.round(Number(seedParam)) : 0;
        const fx = (url.searchParams.get("effects") ?? context.effectsMode ?? "auto") as import("../renderer/preview-engine.js").EffectsPreviewMode;
        const version = context.previews.get(id)?.version ?? 0;
        const cameraHash = url.searchParams.get("camera") ?? "none";
        const layerStateHash = url.searchParams.get("layers") ?? "default";
        let camera: import("../renderer/preview-engine.js").PreviewCameraState | undefined;
        let layerState: import("../renderer/preview-engine.js").PreviewLayerState | undefined;
        if (cameraHash !== "none") {
          try {
            camera = JSON.parse(cameraHash) as import("../renderer/preview-engine.js").PreviewCameraState;
          } catch {
            // Note: ignore malformed camera query param
          }
        }
        if (layerStateHash !== "default") {
          try {
            layerState = JSON.parse(layerStateHash) as import("../renderer/preview-engine.js").PreviewLayerState;
          } catch {
            // Note: ignore malformed layers query param
          }
        }
        const graphRevision = context.hmrEngine?.getGraphRevision() ?? 0;
        const key = `${node.id}:${safeFrame}:${reqScale}:${safeFormat}:${fx}:${version}:${cameraHash}:${layerStateHash}:${graphRevision}:${seedVal}`;
        const cached = context.previewLru.get(key);
        const preview = cached ?? context.cachePreview(key, await context.producePreview(node, safeFrame, { scale: reqScale, format: safeFormat, seed: seedVal, effectsMode: fx, ...(camera ? { camera } : {}), ...(layerState ? { layerState } : {}) }));
        if (preview.buffer.length > 0 && !context.previews.has(id)) {
          context.previews.set(id, { ...preview, version });
        }
        sendPayload(200, { "Content-Type": preview.contentType, "Cache-Control": "no-cache" }, preview.buffer);
        return;
      } catch (error) {
        sendPayload(500, { "Content-Type": "application/json" }, JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
        return;
      }
    }

    const preview = context.previews.get(id);
    if (!preview || preview.buffer.length === 0) {
      sendPayload(404, { "Content-Type": "text/plain" }, "No preview yet");
      return;
    }
    sendPayload(200, { "Content-Type": preview.contentType, "Cache-Control": "no-store" }, preview.buffer);
    return;
  }

  sendPayload(404, { "Content-Type": "text/plain" }, "Not found");
}
