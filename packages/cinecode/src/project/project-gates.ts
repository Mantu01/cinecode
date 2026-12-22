import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { validateConfig } from "../config/validator.js";
import { ErrorCode, isCinecodeError } from "../errors/index.js";
import { referenceWarnings } from "../manifest/references.js";
import { registerProjectFonts } from "../renderer/text/fonts.js";
import { collectDeterminismTargets, scanAuthoredModule } from "../manifest/determinism.js";
import type { ProjectResolution } from "./resolver.js";
import type { ValidationIssue } from "./validate-types.js";

export interface GateResult {
  readonly errors: readonly ValidationIssue[];
  readonly warnings: readonly ValidationIssue[];
}

export async function runConfigGate(resolution: ProjectResolution): Promise<GateResult> {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const validation = validateConfig(resolution.config, resolution.configPath, resolution.root);

  for (const err of validation.errors) {
    errors.push({
      code: err.code,
      severity: "error",
      gate: "config",
      file: err.location?.file ?? resolution.configPath,
      line: err.location?.line,
      column: err.location?.column,
      message: err.message,
      fix: err.fixHint ?? "Fix configuration schema in cinecode.config.ts",
      fixHint: err.fixHint ?? "Fix configuration schema in cinecode.config.ts",
    });
  }
  for (const warn of validation.warnings) {
    warnings.push({
      code: warn.code,
      severity: "warning",
      gate: "config",
      file: warn.location?.file ?? resolution.configPath,
      line: warn.location?.line,
      column: warn.location?.column,
      message: warn.message,
      fix: warn.fixHint ?? "Update configuration property",
      fixHint: warn.fixHint ?? "Update configuration property",
    });
  }
  return { errors, warnings };
}

export async function runManifestGate(resolution: ProjectResolution): Promise<GateResult> {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  for (const err of resolution.validation?.errors ?? []) {
    errors.push({
      code: err.code,
      severity: "error",
      gate: "manifest",
      file: err.location?.file ?? resolution.manifestPath,
      line: err.location?.line,
      column: err.location?.column,
      message: err.message,
      fix: err.fixHint ?? "Fix manifest declaration",
      fixHint: err.fixHint ?? "Fix manifest declaration",
    });
  }
  for (const warn of resolution.validation?.warnings ?? []) {
    warnings.push({
      code: warn.code,
      severity: "warning",
      gate: "manifest",
      file: warn.location?.file ?? resolution.manifestPath,
      line: warn.location?.line,
      column: warn.location?.column,
      message: warn.message,
      fix: warn.fixHint ?? "Check manifest reference",
      fixHint: warn.fixHint ?? "Check manifest reference",
    });
  }

  if (!resolution.validation && resolution.manifest) {
    for (const warn of referenceWarnings(resolution.manifest.manifest)) {
      warnings.push({
        code: warn.code,
        severity: "warning",
        gate: "manifest",
        file: warn.location?.file ?? resolution.manifestPath,
        line: warn.location?.line,
        column: warn.location?.column,
        message: warn.message,
        fix: warn.fixHint ?? "Check reference in manifest",
        fixHint: warn.fixHint ?? "Check reference in manifest",
      });
    }
  }

  return { errors, warnings };
}

export async function runMediaGate(resolution: ProjectResolution): Promise<GateResult> {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  try {
    const media = await resolution.media();
    const manifest = resolution.manifest?.manifest;
    if (manifest) {
      for (const audio of manifest.audio ?? []) {
        if (audio.src) {
          try {
            await media.catalog.resolve(audio.src);
          } catch (error) {
            const coded = isCinecodeError(error) ? error : null;
            errors.push({
              code: coded?.code ?? ErrorCode.CC2001,
              severity: "error",
              gate: "media",
              file: audio.src,
              message: coded ? coded.message : `Referenced audio asset not found: "${audio.src}". ${error instanceof Error ? error.message : ""}`.trim(),
              fix: coded?.fixHint ?? "Ensure media file exists in media directory",
              fixHint: coded?.fixHint ?? "Ensure media file exists in media directory",
            });
          }
        }
      }
    }

    for (const item of media.index.list()) {
      if (!item.exists) {
        errors.push({
          code: ErrorCode.CC2001,
          severity: "error",
          gate: "media",
          file: item.absolutePath,
          message: `Media file does not exist: ${item.absolutePath}`,
          fix: "Ensure the file exists in the media directory",
          fixHint: "Ensure the file exists in the media directory",
        });
        continue;
      }
      try {
        await media.catalog.resolve(item.name);
      } catch (error) {
        const coded = isCinecodeError(error) ? error : null;
        errors.push({
          code: coded?.code ?? ErrorCode.CC2003,
          severity: "error",
          gate: "media",
          file: item.absolutePath,
          message: coded ? coded.message : `Media file unreadable: ${item.absolutePath}. ${error instanceof Error ? error.message : "unknown"}`,
          fix: coded?.fixHint ?? "Ensure the file exists in the media directory and has supported format",
          fixHint: coded?.fixHint ?? "Ensure the file exists in the media directory and has supported format",
        });
      }
    }
  } catch (error) {
    errors.push({
      code: ErrorCode.CC2003,
      severity: "error",
      gate: "media",
      message: `Media resolution error: ${error instanceof Error ? error.message : String(error)}`,
      fix: "Configure a valid media directory in cinecode.config.ts",
      fixHint: "Configure a valid media directory in cinecode.config.ts",
    });
  }

  return { errors, warnings };
}

export async function runFontsGate(resolution: ProjectResolution): Promise<GateResult> {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  const fontResult = registerProjectFonts(resolution.config.fonts, {
    projectRoot: resolution.root,
    mediaDir: resolution.config.mediaDir ?? "media",
  });

  for (const font of fontResult.errors) {
    errors.push({
      code: font.code ?? ErrorCode.CC3006,
      severity: "error",
      gate: "fonts",
      file: font.path,
      message: font.message,
      fix: "Fix font path or provide supported font (.ttf, .otf, .ttc) in media directory",
      fixHint: "Fix font path or provide supported font (.ttf, .otf, .ttc) in media directory",
    });
  }
  for (const font of fontResult.warnings) {
    warnings.push({
      code: font.code ?? ErrorCode.CC3006,
      severity: "warning",
      gate: "fonts",
      file: font.path,
      message: font.message,
      fix: "Remove duplicate font family definition",
      fixHint: "Remove duplicate font family definition",
    });
  }

  return { errors, warnings };
}

export async function runDeterminismGate(resolution: ProjectResolution): Promise<GateResult> {
  const errors: ValidationIssue[] = [];
  const targets = new Set<string>();
  if (resolution.configPath && existsSync(resolution.configPath)) targets.add(resolution.configPath);
  if (resolution.manifestPath && existsSync(resolution.manifestPath)) targets.add(resolution.manifestPath);
  if (resolution.manifest?.entryPath && existsSync(resolution.manifest.entryPath)) targets.add(resolution.manifest.entryPath);
  if (resolution.manifest?.manifest) {
    const entries = [
      ...(resolution.manifest.manifest.scenes ?? []),
      ...(resolution.manifest.manifest.timelines ?? []),
      ...(resolution.manifest.manifest.images ?? []),
      ...(resolution.manifest.manifest.audio ?? []),
    ];
    for (const entry of entries) {
      if (entry.file) {
        const full = resolve(resolution.manifest.rootDir, entry.file);
        if (existsSync(full)) targets.add(full);
      }
    }
  }

  for (const file of collectDeterminismTargets(targets, resolution.root)) {
    const fileErrors = scanAuthoredModule(file, resolution.root);
    for (const issue of fileErrors) {
      errors.push({
        code: issue.code,
        severity: "error",
        gate: "determinism",
        file: issue.location?.file ?? file,
        line: issue.location?.line,
        column: issue.location?.column,
        message: issue.message,
        fix: issue.fixHint ?? "Replace non-deterministic call with deterministic seed API",
        fixHint: issue.fixHint ?? "Replace non-deterministic call with deterministic seed API",
      });
    }
  }

  return { errors, warnings: [] };
}
