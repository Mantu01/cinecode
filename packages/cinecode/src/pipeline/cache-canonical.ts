import { createHash } from "node:crypto";
import { recordDegradation } from "../errors/degradations.js";
import { normalizeTextLineEndings } from "../shared/path-guard.js";

export interface CanonicalState {
  opaque: string[];
  ephemeral: string[];
  moduleBacked: boolean;
}

export function hashText(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

export function digestOf(value: unknown): string {
  return hashText(canonicalJsonString(value));
}

function compareKeys(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function findFunctionValuedProperty(value: unknown, path: string = ""): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "function") return path || "anonymous";
  if (typeof value !== "object") return null;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const match = findFunctionValuedProperty(value[i], `${path}[${i}]`);
      if (match) return match;
    }
    return null;
  }
  for (const [key, val] of Object.entries(value)) {
    const currentPath = path ? `${path}.${key}` : key;
    const match = findFunctionValuedProperty(val, currentPath);
    if (match) return match;
  }
  return null;
}

function functionIdentity(
  fn: (...args: never[]) => unknown,
  path: string,
  state: CanonicalState,
): unknown {
  let source: string;
  try {
    source = normalizeTextLineEndings(Function.prototype.toString.call(fn).trim());
  } catch {
    source = "";
    recordDegradation({
      code: "CC7108",
      what: "function source unavailable",
      reason: "Function.toString failed",
      input: path,
      instead: "resolved function output is used when available",
    });
  }
  const label = path || "anonymous";
  if (source !== "" && !source.includes("[native code]")) {
    if (!state.opaque.includes(label)) state.opaque.push(label);
    if (!state.moduleBacked && !state.ephemeral.includes(label)) state.ephemeral.push(label);
    return { $function: hashText(source) };
  }
  try {
    const output = (fn as () => unknown)();
    if (output !== undefined && typeof output !== "function") {
      return { $function: hashText(canonicalJsonString(output)) };
    }
  } catch {
    state.opaque.push(label);
    state.ephemeral.push(label);
  }
  if (!state.opaque.includes(label)) state.opaque.push(label);
  if (!state.ephemeral.includes(label)) state.ephemeral.push(label);
  return { $opaque: true };
}

export function canonicalize(value: unknown, path: string, state: CanonicalState): unknown {
  if (typeof value === "function") {
    return functionIdentity(value as (...args: never[]) => unknown, path, state);
  }
  if (value === null || typeof value !== "object") {
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    if (typeof value === "bigint") return value.toString();
    return value;
  }
  if (ArrayBuffer.isView(value)) {
    const view = value as ArrayBufferView;
    return createHash("sha256")
      .update(Buffer.from(view.buffer, view.byteOffset, view.byteLength))
      .digest("hex");
  }
  if (value instanceof Map) {
    return Object.fromEntries(
      [...value.entries()]
        .map(([key, entry]) => [String(key), canonicalize(entry, `${path}.${String(key)}`, state)] as const)
        .sort((left, right) => compareKeys(left[0], right[0])),
    );
  }
  if (value instanceof Set) {
    return [...value]
      .map((entry, index) => canonicalize(entry, `${path}[${index}]`, state))
      .map((entry) => canonicalJsonString(entry))
      .sort();
  }
  if (Array.isArray(value)) {
    return value.map((entry, index) => canonicalize(entry, `${path}[${index}]`, state));
  }
  const record = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(record).sort()) {
    if (record[key] === undefined) continue;
    sorted[key] = canonicalize(record[key], path ? `${path}.${key}` : key, state);
  }
  return sorted;
}

export function canonicalJsonString(value: unknown): string {
  return JSON.stringify(canonicalize(value, "", { opaque: [], ephemeral: [], moduleBacked: false }));
}

function digestAudioBuffer(buffer: { data?: unknown; sampleRate?: number; channels?: number; length?: number }): string {
  const { data, sampleRate, channels, length } = buffer;
  const bytes = ArrayBuffer.isView(data as ArrayBufferView)
    ? Buffer.from((data as ArrayBufferView).buffer, (data as ArrayBufferView).byteOffset, (data as ArrayBufferView).byteLength)
    : Buffer.alloc(0);
  return `sr=${sampleRate},ch=${channels},len=${length},sha=${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}`;
}

export function summarizeForHash(composition: unknown): unknown {
  const comp = composition as { rootTimeline?: { tracks?: unknown[] } };
  const tracks = comp?.rootTimeline?.tracks;
  if (!Array.isArray(tracks)) return composition;

  const summarizedTracks = tracks.map((track) => {
    const t = track as { kind?: string; clips?: unknown[] };
    if (t.kind !== "audio" || !Array.isArray(t.clips)) return track;
    return {
      ...t,
      clips: t.clips.map((clip) => {
        const c = clip as { buffer?: { data?: unknown; sampleRate?: number; channels?: number; length?: number } };
        if (!c.buffer) return clip;
        return { ...c, buffer: digestAudioBuffer(c.buffer) };
      }),
    };
  });

  return { ...comp, rootTimeline: { ...(comp.rootTimeline as object), tracks: summarizedTracks } };
}
