import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { syncMediaTypes, validateAirMediaRefs } from "../../authoring/media.js";
import type { ComponentRegistry } from "../../core/define/component-registry.js";
import type { MotionRegistry } from "../../core/define/motion-presets.js";
import type { Composition } from "../../core/types/index.js";
import { createError } from "../../errors/index.js";
import { compileAir, parseAir } from "../../ir/index.js";
import { buildVirtualMediaDts, loadUserModuleNamespace, setHookProjectContext } from "../../loader/index.js";
import { resolveEntryFile } from "../../manifest/index.js";
import type { ProjectContext } from "./project-context.js";

export async function tryLoadAirEntry(
  context: ProjectContext,
  fresh?: boolean,
  readOnly = false,
  compileOptions?: { readonly componentRegistry?: ComponentRegistry; readonly motionRegistry?: MotionRegistry },
): Promise<{ readonly entryPath: string; readonly composition: Composition } | null> {
  if (readOnly) {
    setHookProjectContext({ rootDir: context.root, mediaDir: context.roots.media, readOnly: true });
    buildVirtualMediaDts(context.roots.media);
  } else {
    syncMediaTypes(context.roots.media, context.roots.cache);
  }
  const configured = resolveEntryFile(context.config.project?.entry ?? "./main.ts", context.root);
  const fallbackJs = resolve(context.root, "main.js");
  const entryPath = existsSync(configured)
    ? configured
    : !context.config.project?.entry && existsSync(fallbackJs)
      ? fallbackJs
      : configured;

  if (!existsSync(entryPath)) return null;
  const ns = await loadUserModuleNamespace<Record<string, unknown>>(entryPath, context.root, { fresh });
  const rawExport = ns.default ?? ns.main;
  if (!rawExport || typeof rawExport !== "object") return null;

  if ("rootTimeline" in rawExport) {
    const candidate = rawExport as Partial<Composition> & { rootTimeline?: Composition["rootTimeline"] };
    if (candidate.rootTimeline && typeof candidate.rootTimeline === "object" && Array.isArray(candidate.rootTimeline.tracks)) {
      const normalized: Composition = {
        ...candidate,
        rootTimeline: candidate.rootTimeline,
        name: candidate.name || "main",
        width: candidate.width ?? context.config.video?.width ?? 1920,
        height: candidate.height ?? context.config.video?.height ?? 1080,
        fps: candidate.fps ?? context.config.video?.fps ?? 30,
        background: candidate.background ?? context.config.video?.background ?? "#000000",
        audio: candidate.audio ?? {
          sampleRate: context.config.audio?.sampleRate ?? 48000,
          channels: context.config.audio?.channels ?? 2,
          masterVolume: context.config.audio?.masterVolume ?? 1,
        },
      };
      return { entryPath, composition: normalized };
    }
  }

  if (!("ir" in rawExport)) return null;

  const parsed = parseAir(rawExport);
  if (!parsed.ok) {
    const first = parsed.errors[0]!;
    throw createError(
      first.code,
      { pointer: first.pointer, reason: first.reason, version: String((rawExport as { ir?: unknown }).ir ?? ""), key: "" },
      { location: { file: entryPath }, fixHint: first.fixHint },
    );
  }
  validateAirMediaRefs(parsed.air, context.roots.media, context.root);
  return { entryPath, composition: compileAir(parsed.air, compileOptions) };
}
