import { createError, ErrorCode, isCinecodeError } from "../../errors/index.js";
import { findConfigFile, loadConfig } from "../../config/schema.js";
import { diffThemes, loadTheme, resolveTheme, validateTheme } from "../../theme/index.js";
import { runReport } from "../output/run-report.js";
import { processStdout } from "../output/reporter.js";
import { dirname } from "node:path";

export interface ThemeCommandOptions {
  readonly root?: string;
  readonly config?: string;
  readonly look?: string;
  readonly strict?: boolean;
}

/** CLI handler for `cinecode theme <list|show|diff|check>`. */
export async function themeCommand(
  actionOrOpts: string | ThemeCommandOptions = "show",
  argOrOpts?: string | ThemeCommandOptions,
  maybeOpts?: ThemeCommandOptions,
): Promise<void> {
  const isCtx = (v: unknown): boolean => Boolean(v && typeof v === "object" && "writeBoundary" in v && "spec" in v);
  const action = typeof actionOrOpts === "string" ? actionOrOpts : "show";
  const arg = typeof argOrOpts === "string" ? argOrOpts : undefined;
  const rawOpts = typeof actionOrOpts === "object" && !isCtx(actionOrOpts)
    ? actionOrOpts
    : typeof argOrOpts === "object" && !isCtx(argOrOpts)
      ? argOrOpts
      : !isCtx(maybeOpts)
        ? maybeOpts
        : undefined;
  const opts: ThemeCommandOptions = rawOpts ?? {};
  const foundConfig = opts.config ?? findConfigFile(opts.root);
  const root = opts.root ?? (foundConfig ? dirname(foundConfig) : process.cwd());
  let themePath = "./cinecode.theme.ts";
  let fonts: string[] = [];
  if (foundConfig) {
    try {
      const cfg = await loadConfig(foundConfig);
      themePath = cfg.theme ?? themePath;
      fonts = (cfg.fonts ?? []).map((f) => f.family);
    } catch (error) {
      if (!isCinecodeError(error) || (error.code !== ErrorCode.CC1009 && error.code !== ErrorCode.CC1005)) {
        throw error;
      }
    }
  }
  const loaded = await loadTheme(root, themePath);
  const looks = Object.keys(loaded.theme.looks ?? {});

  if (action === "list") {
    runReport.result({ action, path: loaded.path, looks: ["base", ...looks] });
    if (!runReport.isMachine()) processStdout(`${["base", ...looks].join("\n")}\n`);
    return;
  }

  if (action === "show") {
    const resolved = resolveTheme(loaded.theme, { look: arg ?? opts.look });
    runReport.result({ action, path: loaded.path, look: arg ?? opts.look ?? "base", theme: resolved });
    if (!runReport.isMachine()) processStdout(`${JSON.stringify(resolved, null, 2)}\n`);
    return;
  }

  if (action === "diff") {
    const rawLooks = [arg, opts.look].filter((v): v is string => typeof v === "string" && v.length > 0);
    const fromLook = rawLooks.length >= 2 ? rawLooks[0] : undefined;
    const targetLook = rawLooks.length >= 2 ? rawLooks[1] : (rawLooks[0] ?? looks[0]);
    if (fromLook && fromLook !== "base" && !loaded.theme.looks?.[fromLook]) {
      throw createError(ErrorCode.CC1014, { kind: "theme look", name: fromLook, available: ["base", ...looks].join(", ") });
    }
    if (!targetLook || (targetLook !== "base" && !loaded.theme.looks?.[targetLook])) {
      throw createError(ErrorCode.CC1014, { kind: "theme look", name: targetLook ?? "", available: looks.join(", ") || "none" });
    }
    const baseResolved = resolveTheme(loaded.theme, { look: fromLook && fromLook !== "base" ? fromLook : undefined });
    const targetResolved = resolveTheme(loaded.theme, { look: targetLook !== "base" ? targetLook : undefined });
    const diffs = diffThemes(baseResolved, targetResolved);
    runReport.result({ action, path: loaded.path, from: fromLook ?? "base", look: targetLook, diffs });
    if (!runReport.isMachine()) processStdout(`${JSON.stringify(diffs, null, 2)}\n`);
    return;
  }

  if (action === "check") {
    const issues = validateTheme(loaded.theme, {
      look: arg ?? opts.look,
      fonts,
      source: loaded.source,
      file: loaded.path ?? undefined,
    });
    const failed = issues.some((i) => i.severity === "error" || (opts.strict && i.severity === "warning"));
    runReport.result({ action, path: loaded.path, ok: !failed, issues });
    if (!runReport.isMachine()) {
      for (const issue of issues) {
        const line = `[${issue.code}] ${issue.severity} ${issue.path}: ${issue.message}`;
        if (issue.severity === "error") process.stderr.write(`${line}\n`);
        else processStdout(`${line}\n`);
      }
      if (issues.length === 0) processStdout("theme ok\n");
    }
    if (failed) {
      throw createError(ErrorCode.CC1013, { count: issues.length }, { location: { file: loaded.path ?? themePath } });
    }
    return;
  }

  throw createError(ErrorCode.CC1014, { kind: "theme action", name: action, available: "list, show, diff, check" });
}
