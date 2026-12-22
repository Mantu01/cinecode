import { FIX_HINTS, type ErrorCode } from "../errors/index.js";
import { createProjectResolver } from "../project/resolver.js";
import { runValidation, type ValidateMode, type ValidationIssue, type ValidationReport } from "../project/validate.js";
import { loadTheme, validateTheme, type ThemeDefinition, type ThemeIssue } from "../theme/index.js";

export interface ValidateApiOptions {
  readonly root?: string;
  readonly config?: string;
  readonly mode?: ValidateMode;
  readonly strict?: boolean;
  readonly theme?: ThemeDefinition;
  readonly look?: string;
}

export interface ValidateApiResult extends ValidationReport {
  readonly themeIssues: readonly ThemeIssue[];
}

/** Programmatically validates a Cinecode project and optional theme file or object. */
export async function validate(options: ValidateApiOptions = {}): Promise<ValidateApiResult> {
  const resolution = await createProjectResolver({
    root: options.root,
    config: options.config,
    forValidation: true,
  }).resolve();
  const report = await runValidation(resolution, {
    mode: options.mode ?? "all",
    strict: options.strict,
  });
  const loaded = options.theme
    ? { theme: options.theme, path: null, source: undefined }
    : await loadTheme(resolution.root, resolution.config.theme ?? "./cinecode.theme.ts");
  const fonts = (resolution.config.fonts ?? []).map((f) => f.family);
  const themeIssues = validateTheme(loaded.theme, {
    look: options.look,
    fonts,
    source: loaded.source,
    file: loaded.path ?? undefined,
  });
  const toIssue = (i: ThemeIssue): ValidationIssue => {
    const hint = FIX_HINTS[i.code as ErrorCode] ?? "Fix theme token in cinecode.theme.ts";
    return { code: i.code, severity: i.severity, gate: "theme", file: loaded.path ?? undefined, message: `${i.path}: ${i.message}`, fix: hint, fixHint: hint };
  };
  const includeTheme = Boolean(options.theme || options.look);
  const errors = includeTheme ? [...report.errors, ...themeIssues.filter((i) => i.severity === "error").map(toIssue)] : [...report.errors];
  const warnings = includeTheme ? [...report.warnings, ...themeIssues.filter((i) => i.severity === "warning").map(toIssue)] : [...report.warnings];
  const themeFailed = themeIssues.some((i) => i.severity === "error" || (options.strict && i.severity === "warning"));
  return {
    ...report,
    ok: report.ok && !themeFailed && errors.length === 0 && (!options.strict || warnings.length === 0),
    errors,
    warnings,
    themeIssues,
  };
}
