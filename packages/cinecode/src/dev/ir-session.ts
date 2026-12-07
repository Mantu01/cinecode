import { isAbsolute, resolve } from "node:path";
import type { Composition, VisualClip } from "../core/types/index.js";
import { createError, ErrorCode } from "../errors/index.js";
import { assertPathInsideRoot } from "../media/paths.js";
import type { ClientSession } from "./server-types.js";

export interface JsonPatchOp {
  readonly op: "add" | "remove" | "replace" | "move" | "copy" | "test";
  readonly path: string;
  readonly value?: unknown;
  readonly from?: string;
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function splitPointer(pointer: string): string[] {
  if (pointer === "") return [];
  if (!pointer.startsWith("/")) {
    throw createError(ErrorCode.CC1014, { kind: "JSON Pointer", name: pointer, available: "RFC 6901 pointer starting with '/'" });
  }
  return pointer
    .slice(1)
    .split("/")
    .map((seg) => seg.replace(/~1/g, "/").replace(/~0/g, "~"));
}

function getAt(doc: unknown, segments: readonly string[]): unknown {
  let cur: unknown = doc;
  for (const seg of segments) {
    if (FORBIDDEN_KEYS.has(seg) || cur === null || typeof cur !== "object") {
      throw createError(ErrorCode.CC1014, { kind: "patch path", name: seg, available: "valid object/array key" });
    }
    cur = Array.isArray(cur) ? cur[Number(seg)] : (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function applyJsonPatch(doc: unknown, ops: readonly JsonPatchOp[]): unknown {
  let root = cloneJson(doc);
  for (const op of ops) {
    if (!op || typeof op !== "object" || typeof op.op !== "string" || typeof op.path !== "string") {
      throw createError(ErrorCode.CC1014, { kind: "patch op", name: String(op), available: "add, remove, replace, move, copy, test" });
    }
    const segs = splitPointer(op.path);
    if (segs.some((s) => FORBIDDEN_KEYS.has(s))) {
      throw createError(ErrorCode.CC1014, { kind: "patch key", name: op.path, available: "safe property name" });
    }
    if (segs.length === 0) {
      if (op.op === "replace" || op.op === "add") {
        root = cloneJson(op.value);
        continue;
      }
      throw createError(ErrorCode.CC1014, { kind: "patch op", name: op.op, available: "replace, add at root" });
    }

    const parent = getAt(root, segs.slice(0, -1));
    const key = segs[segs.length - 1]!;
    if (parent === null || typeof parent !== "object") {
      throw createError(ErrorCode.CC1014, { kind: "patch target", name: op.path, available: "object or array" });
    }

    if (op.op === "test") {
      const actual = Array.isArray(parent) ? parent[Number(key)] : (parent as Record<string, unknown>)[key];
      if (JSON.stringify(actual) !== JSON.stringify(op.value)) {
        throw createError(ErrorCode.CC1012, { reason: `patch test failed at ${op.path}` });
      }
    } else if (op.op === "remove") {
      if (Array.isArray(parent)) parent.splice(Number(key), 1);
      else delete (parent as Record<string, unknown>)[key];
    } else if (op.op === "add" || op.op === "replace") {
      const val = cloneJson(op.value);
      if (Array.isArray(parent)) {
        if (op.op === "add" && key === "-") parent.push(val);
        else if (op.op === "add") parent.splice(Number(key), 0, val);
        else parent[Number(key)] = val;
      } else {
        (parent as Record<string, unknown>)[key] = val;
      }
    } else if (op.op === "copy" || op.op === "move") {
      if (!op.from) throw createError(ErrorCode.CC1014, { kind: "patch op", name: op.op, available: "from pointer" });
      const fromSegs = splitPointer(op.from);
      const val = cloneJson(getAt(root, fromSegs));
      if (op.op === "move") {
        const fromParent = getAt(root, fromSegs.slice(0, -1));
        const fromKey = fromSegs[fromSegs.length - 1]!;
        if (Array.isArray(fromParent)) fromParent.splice(Number(fromKey), 1);
        else if (fromParent && typeof fromParent === "object") delete (fromParent as Record<string, unknown>)[fromKey];
      }
      if (Array.isArray(parent)) parent.splice(Number(key), 0, val);
      else (parent as Record<string, unknown>)[key] = val;
    } else {
      throw createError(ErrorCode.CC1014, { kind: "patch op", name: op.op, available: "add, remove, replace, move, copy, test" });
    }
  }
  return root;
}

export function computeAffectedFrameRanges(prev: Composition, next: Composition): readonly [number, number][] | "all" {
  if (prev.width !== next.width || prev.height !== next.height || prev.fps !== next.fps || prev.background !== next.background) {
    return "all";
  }
  const fps = next.fps || 30;
  const ranges: [number, number][] = [];
  const prevClips = new Map<string, VisualClip>();
  for (const tr of prev.rootTimeline.tracks) {
    if (tr.kind !== "visual") continue;
    tr.clips.forEach((c, idx) => prevClips.set(`${tr.name}:${c.name ?? idx}`, c));
  }
  const seen = new Set<string>();
  for (const tr of next.rootTimeline.tracks) {
    if (tr.kind !== "visual") continue;
    tr.clips.forEach((c, idx) => {
      const key = `${tr.name}:${c.name ?? idx}`;
      seen.add(key);
      const old = prevClips.get(key);
      if (!old || JSON.stringify(old) !== JSON.stringify(c)) {
        const s = typeof c.start === "number" ? c.start : 0;
        const d = typeof c.duration === "number" ? c.duration : 5;
        ranges.push([Math.max(0, Math.floor(s * fps)), Math.ceil((s + d) * fps)]);
        if (old) {
          const os = typeof old.start === "number" ? old.start : 0;
          const od = typeof old.duration === "number" ? old.duration : 5;
          ranges.push([Math.max(0, Math.floor(os * fps)), Math.ceil((os + od) * fps)]);
        }
      }
    });
  }
  for (const [key, old] of prevClips) {
    if (!seen.has(key)) {
      const os = typeof old.start === "number" ? old.start : 0;
      const od = typeof old.duration === "number" ? old.duration : 5;
      ranges.push([Math.max(0, Math.floor(os * fps)), Math.ceil((os + od) * fps)]);
    }
  }
  return ranges;
}

export function invalidateFrameRanges(
  session: ClientSession,
  nodeId: string,
  ranges: readonly [number, number][] | "all",
): void {
  if (ranges === "all") {
    for (const [key, entry] of session.frameCache.entries()) {
      if (key.startsWith(`${nodeId}:`)) {
        session.cacheBytes -= entry.buffer.length;
        session.frameCache.delete(key);
      }
    }
    return;
  }
  for (const [key, entry] of session.frameCache.entries()) {
    if (!key.startsWith(`${nodeId}:`)) continue;
    const hit = ranges.some(([start, end]) => entry.frame >= start && entry.frame <= end);
    if (hit) {
      session.cacheBytes -= entry.buffer.length;
      session.frameCache.delete(key);
    }
  }
}

export function resolveSafeSourcePath(rootDir: string, sourceDir: string, requestedPath?: string): string {
  const base = resolve(sourceDir);
  const target = requestedPath
    ? (isAbsolute(requestedPath) ? resolve(requestedPath) : resolve(base, requestedPath))
    : resolve(base, "main.air.json");
  void rootDir;
  try {
    return assertPathInsideRoot(base, target, "ir/save");
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw createError(ErrorCode.CC1012, { reason }, { cause: err });
  }
}
