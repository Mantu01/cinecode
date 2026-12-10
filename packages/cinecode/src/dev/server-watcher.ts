import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { createProjectResolver } from "../cli/resolve/project-resolver.js";
import { runCheck, type CheckReport } from "../cli/gate/check.js";
import { HmrEngine } from "./hmr/engine.js";
import { PROTOCOL_VERSION } from "./protocol.js";
import type { PreviewServerContext } from "./server-types.js";

export function computeValidationKey(context: PreviewServerContext): string {
  const hash = createHash("sha256");
  const files = new Set([context.options.configPath, ...context.graph.allTrackedFiles()].filter(Boolean));
  for (const file of files) {
    hash.update(file);
    try {
      hash.update(readFileSync(file));
    } catch {
      hash.update("missing");
    }
  }
  const mediaRoot = resolve(context.options.rootDir, context.options.config.mediaDir ?? "./media");
  try {
    for (const entry of readdirSync(mediaRoot, { recursive: true }).map(String).sort()) {
      const full = resolve(mediaRoot, entry);
      try {
        const stat = statSync(full);
        if (stat.isFile()) hash.update(`${entry}:${stat.size}:${stat.mtimeMs}`);
      // Note: handled: best-effort operation; failure is non-fatal
      } catch {
        // Note: media entry disappeared during the scan
      }
    }
  // Note: handled: best-effort operation; failure is non-fatal
  } catch {
    // Note: media directory may not exist yet
  }
  return hash.digest("hex");
}

export async function validateProject(context: PreviewServerContext): Promise<CheckReport> {
  const key = computeValidationKey(context);
  const cached = context.validationCache.get(key);
  if (cached) {
    context.validationCache.delete(key);
    context.validationCache.set(key, cached);
    context.broadcast({ type: "validation", version: PROTOCOL_VERSION, report: cached });
    return cached;
  }

  let report: CheckReport;
  try {
    const resolver = createProjectResolver({
      root: context.options.rootDir,
      config: context.options.configPath,
      fresh: true,
    });
    report = await runCheck(await resolver.resolve());
  } catch (err: unknown) {
    const e = err as { code?: string; message?: string; location?: { file?: string }; fixHint?: string } | null;
    report = {
      ok: false,
      errors: [
        {
          code: e?.code ?? "CC1009",
          message: e?.message ?? String(err),
          file: e?.location?.file ?? context.options.project.entryPath,
          fixHint: e?.fixHint,
          severity: "error",
          category: "config",
        },
      ],
      warnings: [],
      notes: [],
      categories: {
        config: { errors: 1, warnings: 0 },
        authoring: { errors: 0, warnings: 0 },
        media: { errors: 0, warnings: 0 },
        fonts: { errors: 0, warnings: 0 },
        determinism: { errors: 0, warnings: 0 },
      },
    };
  }

  context.validationCache.set(key, report);
  while (context.validationCache.size > 32) {
    const oldest = context.validationCache.keys().next().value;
    if (oldest === undefined) break;
    context.validationCache.delete(oldest);
  }

  context.broadcast({ type: "validation", version: PROTOCOL_VERSION, report });
  if (!report.ok && report.errors.length > 0) {
    const first = report.errors[0]!;
    context.broadcast({
      type: "error",
      code: first.code,
      message: first.message,
      fixHint: first.fixHint,
      location: { file: first.file, line: first.line, column: first.column },
    });
  }
  return report;
}

export async function handleFileChanges(
  context: PreviewServerContext,
  files: readonly string[],
): Promise<void> {
  const engine = context.hmrEngine ?? new HmrEngine({
    rootDir: context.options.rootDir,
    config: context.options.config,
    configPath: context.options.configPath,
    project: context.projectSnapshot,
    overrideComposition: context.overrideComposition,
    airDocument: context.airDocument,
  });
  await engine.handleChanges(context, files);
}
