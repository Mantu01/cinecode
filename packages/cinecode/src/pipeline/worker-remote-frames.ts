import type { MessagePort } from "node:worker_threads";
import type { Composition } from "../core/types/index.js";
import {
  setDisableLocalVideoDecode,
  videoFrameRefsFor,
  hasVideoFrameCached,
  storeRemoteVideoFrame,
  type RenderSession,
} from "../renderer/engine.js";
import { createCacheClient, type CacheClient } from "./cache-channel.js";
import { applySharedAssetResponse, collectMissingSharedAssetKeys } from "./shared-assets.js";
import { createError, ErrorCode } from "../errors/index.js";

const clients = new WeakMap<MessagePort, CacheClient>();
const disabledSessions = new WeakSet<RenderSession>();

/** One cache client per port; a client that is never requested is never created. */
export function getRemoteCacheClient(port: MessagePort): CacheClient {
  const existing = clients.get(port);
  if (existing) return existing;
  const client = createCacheClient(port);
  clients.set(port, client);
  return client;
}

export function disposeRemoteCacheClient(port: MessagePort): void {
  const client = clients.get(port);
  if (!client) return;
  client.dispose();
  clients.delete(port);
}

export function disableWorkerLocalDecode(session?: RenderSession): Promise<void> {
  if (!session) {
    return Promise.reject(createError(ErrorCode.CC4010, { frame: 0, reason: "RenderSession is required for disableWorkerLocalDecode" }));
  }
  if (!disabledSessions.has(session)) {
    setDisableLocalVideoDecode(true, session);
    disabledSessions.add(session);
  }
  return Promise.resolve();
}

export function resetWorkerLocalDecode(session?: RenderSession): void {
  if (session) {
    disabledSessions.delete(session);
  }
}

export async function fetchRemoteFrames(
  port: MessagePort | null,
  composition: Composition,
  frames: readonly number[],
  session?: RenderSession,
): Promise<number> {
  if (!port) return 0;
  if (!session) {
    throw createError(ErrorCode.CC4010, { frame: 0, reason: "RenderSession is required for fetchRemoteFrames" });
  }
  const assetKeys = collectMissingSharedAssetKeys(composition, session);
  const refs = await videoFrameRefsFor(composition, frames, session);
  const misses = refs.filter((ref) => !hasVideoFrameCached(ref.src, ref.sourceFrame, session));
  const hits = refs.length - misses.length;
  const videoKeys = misses.map((ref) => `video:${ref.src}@${ref.sourceFrame}`);
  const allKeys = [...assetKeys, ...videoKeys];
  if (allKeys.length === 0) return hits;

  const cacheClient = getRemoteCacheClient(port);
  const responses = await cacheClient.requestBatch(allKeys);
  for (let i = 0; i < assetKeys.length; i++) {
    applySharedAssetResponse(assetKeys[i]!, responses[i]!, session);
  }
  for (let i = 0; i < misses.length; i++) {
    const ref = misses[i]!;
    const response = responses[assetKeys.length + i];
    if (!response || !response.hit || !response.data) {
      if (response?.error) {
        throw createError(ErrorCode.CC4001, { frame: ref.sourceFrame, source: ref.src, reason: response.error });
      }
      continue;
    }
    if (response.width !== undefined && response.height !== undefined) {
      storeRemoteVideoFrame(
        ref.src,
        {
          buffer: response.data,
          width: response.width,
          height: response.height,
          format: (response.format as "rgba" | "rgb24") ?? "rgba",
        },
        ref.sourceFrame,
        session,
      );
    } else {
      try {
        const payload = JSON.parse(response.data.toString("utf8")) as {
          buffer: string;
          width: number;
          height: number;
          format: "rgba" | "rgb24";
        };
        storeRemoteVideoFrame(
          ref.src,
          {
            buffer: Buffer.from(payload.buffer, "base64"),
            width: payload.width,
            height: payload.height,
            format: payload.format,
          },
          ref.sourceFrame,
          session,
        );
      // Note: handled: best-effort operation; failure is non-fatal
      } catch {
        // Note: source frame decode error handled during render stage
      }
    }
  }
  return hits;
}
