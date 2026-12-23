import { existsSync, readdirSync } from "node:fs";
import { basename, extname, resolve } from "node:path";
import { resolveProjectRoots } from "../config/roots.js";
import { createError, ErrorCode, FIX_HINTS, isCinecodeError } from "../errors/index.js";
import { loadTheme, validateTheme, type ThemeDefinition } from "../theme/index.js";
import { allClips } from "../core/types/tracks.js";
import { validateKeyframes } from "../core/keyframes/index.js";
import { checkMissingGlyphs } from "../renderer/text/engine.js";
import { runRuntimeGate, runCapabilityGate, runResourcesGate } from "./sys-gates.js";
import {
  runConfigGate,
  runDeterminismGate,
  runFontsGate,
  runManifestGate,
  runMediaGate,
  type GateResult,
} from "./project-gates.js";
import type { Composition } from "../core/types/index.js";
import type { CompositionValidation } from "../core/validation/composition.js";
import type { ProjectResolution } from "./resolver.js";
import type { ValidationGate, ValidationIssue } from "./validate-types.js";

export type { GateResult };

async function runModulesGate(resolution: ProjectResolution): Promise<GateResult> {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  let compositions: readonly Composition[];
  try {
    compositions = await resolution.all();
  } catch (error) {
    const coded = isCinecodeError(error)
      ? error
      : createError(ErrorCode.CC1010, { path: resolution.configPath, reason: error instanceof Error ? error.message : String(error) });
    errors.push({
      code: coded.code,
      severity: "error",
      gate: "modules",
      file: coded.location?.file ?? resolution.configPath,
      line: coded.location?.line,
      column: coded.location?.column,
      message: coded.message,
      fix: coded.fixHint ?? "Ensure module exports valid defineScene or defineTimeline",
      fixHint: coded.fixHint ?? "Ensure module exports valid defineScene or defineTimeline",
    });
    return { errors, warnings };
  }

  let timelineResults: readonly CompositionValidation[];
  try {
    timelineResults = await resolution.validateCompositions();
  } catch (error) {
    const coded = isCinecodeError(error)
      ? error
      : createError(ErrorCode.CC1010, { path: resolution.configPath, reason: error instanceof Error ? error.message : String(error) });
    errors.push({
      code: coded.code,
      severity: "error",
      gate: "modules",
      file: coded.location?.file ?? resolution.configPath,
      line: coded.location?.line,
      column: coded.location?.column,
      message: coded.message,
      fix: coded.fixHint,
      fixHint: coded.fixHint,
    });
    return { errors, warnings };
  }

  for (const result of timelineResults) {
    for (const issue of result.errors) {
      errors.push({
        code: issue.code,
        severity: "error",
        gate: "modules",
        file: issue.position?.file ?? resolution.configPath,
        line: issue.position?.line,
        column: issue.position?.column,
        message: issue.message,
        fix: issue.hint ?? "Correct clip timing or placement",
        fixHint: issue.hint ?? "Correct clip timing or placement",
      });
    }
    for (const issue of result.warnings) {
      warnings.push({
        code: issue.code,
        severity: "warning",
        gate: "modules",
        file: issue.position?.file ?? resolution.configPath,
        line: issue.position?.line,
        column: issue.position?.column,
        message: issue.message,
        fix: issue.hint ?? "Review clip timing or placement",
        fixHint: issue.hint ?? "Review clip timing or placement",
      });
    }
  }

  for (const composition of compositions) {
    for (const clip of allClips(composition.rootTimeline)) {
      const kfProps = (clip as { keyframes?: readonly (readonly [string, readonly (readonly [number, unknown])[]])[] }).keyframes;
      if (Array.isArray(kfProps)) {
        for (const [property, tuples] of kfProps) {
          const engineKeyframes = tuples.map((t: readonly [number, unknown]) => ({ atFrames: t[0], value: t[1] }));
          try {
            validateKeyframes(property, engineKeyframes, { file: resolution.configPath, line: 0, column: 0 });
          } catch (error) {
            errors.push({
              code: ErrorCode.CC3004,
              severity: "error",
              gate: "modules",
              file: resolution.configPath,
              message: error instanceof Error ? error.message : String(error),
              fix: "Sort keyframes by time and remove duplicate times",
              fixHint: "Sort keyframes by time and remove duplicate times",
            });
          }
        }
      }
      if (clip.type === "text") {
        const missing = checkMissingGlyphs(clip.content, {
          fontFamily: clip.fontFamily ?? "sans-serif",
          fontWeight: clip.fontWeight ?? "normal",
          fontStyle: clip.fontStyle ?? "normal",
          fontSize: clip.fontSize,
          lineHeight: clip.lineHeight ?? 1.2,
          letterSpacing: clip.letterSpacing ?? 0,
          align: clip.align ?? "left",
        });
        if (missing.length > 0) {
          warnings.push({
            code: ErrorCode.CC3006,
            severity: "warning",
            gate: "modules",
            message: `Text clip may be missing glyphs: ${missing.join(", ")}`,
            file: resolution.configPath,
            fix: "Register a font covering these glyphs",
            fixHint: "Register a font covering these glyphs",
          });
        }
      }
    }
  }

  return { errors, warnings };
}

function discoverMediaFontFamilies(resolution: ProjectResolution): string[] {
  const dir = resolve(resolveProjectRoots(resolution.root, resolution.config).media, "fonts");
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && /\.(ttf|otf|ttc|woff2?)$/i.test(e.name))
    .map((e) => basename(e.name, extname(e.name)));
}

async function runThemeGate(
  resolution: ProjectResolution,
  options?: { readonly theme?: ThemeDefinition; readonly look?: string },
): Promise<GateResult> {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const themePath = resolution.config.theme ?? "./cinecode.theme.ts";
  try {
    const loaded = options?.theme
      ? { theme: options.theme, path: null, source: undefined }
      : await loadTheme(resolution.root, themePath);
    if (!options?.theme && !loaded.path) return { errors, warnings };
    const configFonts = (resolution.config.fonts ?? []).map((f) => f.family);
    const fonts = [...new Set([...configFonts, ...discoverMediaFontFamilies(resolution)])];
    const issues = validateTheme(loaded.theme, { look: options?.look, fonts, source: loaded.source, file: loaded.path ?? undefined });
    for (const issue of issues) {
      const hint = FIX_HINTS[issue.code as ErrorCode] ?? "Fix theme token in cinecode.theme.ts";
      const entry: ValidationIssue = {
        code: issue.code,
        severity: issue.severity,
        gate: "theme",
        file: loaded.path ?? undefined,
        message: `${issue.path}: ${issue.message}`,
        fix: hint,
        fixHint: hint,
      };
      if (issue.severity === "error") errors.push(entry);
      else warnings.push(entry);
    }
  } catch (error) {
    const coded = isCinecodeError(error)
      ? error
      : createError(ErrorCode.CC1003, { key: "theme", path: themePath, reason: error instanceof Error ? error.message : String(error) });
    errors.push({
      code: coded.code,
      severity: "error",
      gate: "theme",
      file: themePath,
      message: coded.message,
      fix: coded.fixHint,
      fixHint: coded.fixHint,
    });
  }
  return { errors, warnings };
}

export async function runSingleGate(
  gate: ValidationGate,
  resolution: ProjectResolution,
  options?: { readonly theme?: ThemeDefinition; readonly look?: string },
): Promise<GateResult> {
  switch (gate) {
    case "runtime":
      return runRuntimeGate();
    case "config":
      return runConfigGate(resolution);
    case "theme":
      return runThemeGate(resolution, options);
    case "manifest":
      return runManifestGate(resolution);
    case "modules":
      return runModulesGate(resolution);
    case "media":
      return runMediaGate(resolution);
    case "fonts":
      return runFontsGate(resolution);
    case "determinism":
      return runDeterminismGate(resolution);
    case "capability":
      return runCapabilityGate(resolution);
    case "resources":
      return runResourcesGate(resolution);
  }
}
