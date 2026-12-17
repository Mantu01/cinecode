import { extractCodeFrame } from "../../errors/code-frame.js";
import { cleanStackTrace, isCinecodeError, mapUserModuleError } from "../../errors/index.js";
import type { TypecheckDiagnosticItem } from "./typecheck-worker.js";

export type OverlaySourceKind = "hmr" | "typecheck" | "startup" | "render" | "plugin";

export type OverlayCategory = "Syntax" | "TypeScript" | "Runtime" | "Config" | "Media";

/** Maps an error code family and overlay source to the Studio error category pill. */
export function overlayCategoryFor(code: string, source: OverlaySourceKind): OverlayCategory {
  if (source === "typecheck") return "TypeScript";
  if (source === "hmr") return "Syntax";
  if (source === "startup") return "Config";
  const family = Number(code.slice(2, 3));
  if (family === 1) return "Config";
  if (family === 2) return "Media";
  return "Runtime";
}

export interface OverlayDiagnosticEntry {
  readonly code: string;
  readonly category: OverlayCategory;
  readonly severity: "error" | "warning";
  readonly message: string;
  readonly fixHint: string;
  readonly docs: string;
  readonly location?: {
    readonly file?: string;
    readonly line?: number;
    readonly column?: number;
  };
  readonly file?: string;
  readonly line?: number;
  readonly column?: number;
  readonly codeFrame?: string;
  readonly stack?: string;
}

export interface ErrorOverlayPayload {
  readonly type: "error:overlay";
  readonly version: number;
  readonly code: string;
  readonly category: OverlayCategory;
  readonly message: string;
  readonly file?: string;
  readonly line?: number;
  readonly column?: number;
  readonly location?: {
    readonly file?: string;
    readonly line?: number;
    readonly column?: number;
  };
  readonly codeFrame?: string;
  readonly stack?: string;
  readonly fixHint?: string;
  readonly docs: string;
  readonly recoverable: boolean;
  readonly source: OverlaySourceKind;
  readonly timestamp: number;
  readonly errors: readonly OverlayDiagnosticEntry[];
}

function docsPathForCode(code: string): string {
  return `messages/${code.toLowerCase()}.md`;
}

/** Converts any user module, runtime, or manifest error into a rich Studio error:overlay payload. */
export function toErrorOverlay(
  error: unknown,
  fallbackFile?: string,
  source: OverlaySourceKind = "hmr",
  recoverable = true,
): ErrorOverlayPayload {
  const mapped = mapUserModuleError(error, fallbackFile);
  const message = isCinecodeError(error) || mapped === error
    ? mapped.message
    : error instanceof Error
      ? error.message
      : String(error);
  const fixHint = mapped.fixHint ?? "Fix the syntax or runtime error and save again.";
  const file = mapped.location?.file ?? fallbackFile;
  const line = mapped.location?.line;
  const column = mapped.location?.column;
  const codeFrame = (file && line !== undefined
    ? extractCodeFrame(file, line, column, { contextLines: 4, color: false })
    : undefined) ?? mapped.codeFrame;
  const stack = cleanStackTrace(
    mapped.cause instanceof Error ? (mapped.cause.stack ?? mapped.stack) : mapped.stack,
  );
  const docs = docsPathForCode(mapped.code);
  const location = file || line !== undefined || column !== undefined
    ? { ...(file ? { file } : {}), ...(line !== undefined ? { line } : {}), ...(column !== undefined ? { column } : {}) }
    : undefined;

  const entry: OverlayDiagnosticEntry = {
    code: mapped.code,
    category: overlayCategoryFor(mapped.code, source),
    severity: "error",
    message,
    fixHint,
    docs,
    ...(location ? { location } : {}),
    ...(file ? { file } : {}),
    ...(line !== undefined ? { line } : {}),
    ...(column !== undefined ? { column } : {}),
    ...(codeFrame ? { codeFrame } : {}),
    ...(stack ? { stack } : {}),
  };

  return {
    type: "error:overlay",
    version: 1,
    code: mapped.code,
    category: overlayCategoryFor(mapped.code, source),
    message,
    ...(location ? { location } : {}),
    ...(file ? { file } : {}),
    ...(line !== undefined ? { line } : {}),
    ...(column !== undefined ? { column } : {}),
    ...(codeFrame ? { codeFrame } : {}),
    ...(stack ? { stack } : {}),
    fixHint,
    docs,
    recoverable,
    source,
    timestamp: Date.now(),
    errors: [entry],
  };
}

/** Converts background TypeScript diagnostics into a structured error:overlay payload. */
export function diagnosticsToErrorOverlay(diagnostics: readonly TypecheckDiagnosticItem[]): ErrorOverlayPayload | null {
  const first = diagnostics.find((d) => d.severity === "error") ?? diagnostics[0];
  if (!first) return null;
  const errors: OverlayDiagnosticEntry[] = diagnostics.map((d) => ({
    code: d.code,
    category: "TypeScript" as const,
    severity: d.severity,
    message: d.message,
    fixHint: d.fixHint,
    docs: docsPathForCode(d.code),
    location: { file: d.file, ...(d.line !== undefined ? { line: d.line } : {}), ...(d.column !== undefined ? { column: d.column } : {}) },
    file: d.file,
    ...(d.line !== undefined ? { line: d.line } : {}),
    ...(d.column !== undefined ? { column: d.column } : {}),
    ...(d.codeFrame ? { codeFrame: d.codeFrame } : {}),
  }));
  const primary = errors[0]!;
  return {
    type: "error:overlay",
    version: 1,
    code: primary.code,
    category: "TypeScript",
    message: primary.message,
    location: primary.location,
    file: primary.file,
    ...(primary.line !== undefined ? { line: primary.line } : {}),
    ...(primary.column !== undefined ? { column: primary.column } : {}),
    ...(primary.codeFrame ? { codeFrame: primary.codeFrame } : {}),
    fixHint: primary.fixHint,
    docs: primary.docs,
    recoverable: true,
    source: "typecheck",
    timestamp: Date.now(),
    errors,
  };
}
