import { createProjectResolver } from "../project/resolver.js";
import { runValidation, type ValidateMode, type ValidationReport } from "../project/validate.js";
import type { ThemeDefinition, ThemeIssue } from "../theme/index.js";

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
    theme: options.theme,
    look: options.look,
  });
  const themeIssues: ThemeIssue[] = [...report.errors, ...report.warnings]
    .filter((i) => i.gate === "theme")
    .map((i) => ({
      code: i.code,
      path: i.message.split(":")[0] ?? "theme",
      message: i.message,
      severity: i.severity,
    }));
  return { ...report, themeIssues };
}
