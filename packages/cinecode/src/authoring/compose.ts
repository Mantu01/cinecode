import { createError } from "../errors/index.js";
import { parseAir } from "../ir/parse.js";
import type { AirDocument, AirTrack } from "../ir/schema.js";
import { assertKnownKeys, unwrapNode } from "./chain.js";
import type { ComposeChild, ComposeOptions, TrackBuilderResult } from "./types.js";

const COMPOSE_OPTION_KEYS = [
  "name",
  "size",
  "fps",
  "duration",
  "defaultDuration",
  "readingWpm",
  "minTextDuration",
  "markers",
  "workArea",
  "background",
  "safeArea",
  "lang",
  "audio",
  "outputs",
] as const;

function isTrackBuilder(item: ComposeChild): item is TrackBuilderResult {
  return "kind" in item && item.kind === "track";
}

/**
 * Builds a validated AIR v1 document from declarative options and track/node children.
 *
 * @example
 * ```ts
 * import { compose, solid, text } from "cinecode";
 * export default compose({ name: "intro", size: "1080p", fps: 30 }, [
 *   solid("#0f172a").for("2s"),
 *   text("Hello", { fontSize: 72 }).for("2s"),
 * ]);
 * ```
 */
export function compose(
  options: ComposeOptions = {},
  children: readonly ComposeChild[] = [],
  extras: Partial<ComposeOptions> = {},
): AirDocument {
  assertKnownKeys(options as Record<string, unknown>, COMPOSE_OPTION_KEYS, "compose");
  assertKnownKeys(extras as Record<string, unknown>, COMPOSE_OPTION_KEYS, "compose");
  const merged = { ...options, ...extras };

  const tracks: AirTrack[] = [];
  let looseIndex = 0;

  for (const child of children) {
    if (isTrackBuilder(child)) {
      const rec = child as TrackBuilderResult & Record<string, unknown>;
      const trackExtras: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(rec)) {
        if (k !== "kind" && k !== "id" && k !== "trackKind" && k !== "clips" && v !== undefined) {
          trackExtras[k] = v;
        }
      }
      tracks.push({
        id: child.id,
        ...(child.trackKind !== undefined ? { kind: child.trackKind } : {}),
        ...trackExtras,
        clips: [...child.clips],
      } as AirTrack);
    } else {
      const id = looseIndex === 0 ? "main" : `layer-${looseIndex}`;
      looseIndex += 1;
      tracks.push({ id, clips: [unwrapNode(child)] });
    }
  }

  if (tracks.length === 0) {
    tracks.push({ id: "main", clips: [] });
  }

  const raw: Record<string, unknown> = {
    ir: "1",
    name: merged.name ?? "untitled",
    size: merged.size ?? "1080p",
    fps: merged.fps ?? 30,
    tracks,
    ...(merged.duration !== undefined ? { duration: merged.duration } : {}),
    ...(merged.defaultDuration !== undefined ? { defaultDuration: merged.defaultDuration } : {}),
    ...(merged.readingWpm !== undefined ? { readingWpm: merged.readingWpm } : {}),
    ...(merged.minTextDuration !== undefined ? { minTextDuration: merged.minTextDuration } : {}),
    ...(merged.markers !== undefined ? { markers: merged.markers } : {}),
    ...(merged.workArea !== undefined ? { workArea: merged.workArea } : {}),
    ...(merged.background !== undefined ? { background: merged.background } : {}),
    ...(merged.safeArea !== undefined ? { safeArea: merged.safeArea } : {}),
    ...(merged.lang !== undefined ? { lang: merged.lang } : {}),
    ...(merged.audio !== undefined ? { audio: merged.audio } : {}),
    ...(merged.outputs !== undefined ? { outputs: merged.outputs } : {}),
  };

  const parsed = parseAir(raw);
  if (!parsed.ok) {
    const first = parsed.errors[0]!;
    throw createError(
      first.code,
      { pointer: first.pointer, reason: first.reason, version: "1", key: "" },
      { fixHint: first.fixHint },
    );
  }
  return parsed.air;
}
