import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { syncMediaTypes, validateAirMediaRefs } from "../../authoring/media.js";
import type { Composition } from "../../core/types/index.js";
import { createError } from "../../errors/index.js";
import { compileAir, parseAir } from "../../ir/index.js";
import { loadUserModuleNamespace } from "../../loader/index.js";
import { resolveEntryFile } from "../../manifest/index.js";
import type { ProjectContext } from "./project-context.js";

export async function tryLoadAirEntry(
  context: ProjectContext,
  fresh?: boolean,
): Promise<{ readonly entryPath: string; readonly composition: Composition } | null> {
  syncMediaTypes(context.roots.media, context.roots.cache);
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
  if (!rawExport || typeof rawExport !== "object" || !("ir" in rawExport)) return null;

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
  return { entryPath, composition: compileAir(parsed.air) };
}
