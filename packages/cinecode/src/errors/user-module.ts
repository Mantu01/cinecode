import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ErrorCode } from "./code-enum.js";
import { createError, isCinecodeError, type CinecodeError, type ErrorLocation } from "./codes.js";
import { extractCodeFrame } from "./code-frame.js";

export interface UserModuleLikeError extends Error {
  readonly code: string;
  readonly file: string;
  readonly cause?: unknown;
}

const FILE_URL_FRAME = /(file:\/\/\/?[^\r\n)]+?):(\d+)(?::(\d+))?(?=[\s)]|$)/;
const OS_PATH_FRAME = /((?:[a-zA-Z]:[\\/]|\/)[^()\r\n]+?\.(?:[cm]?[tj]sx?|json)):(\d+)(?::(\d+))?/i;

export function isUserModuleLikeError(error: unknown): error is UserModuleLikeError {
  if (!(error instanceof Error)) return false;
  const code = (error as { code?: unknown }).code;
  const file = (error as { file?: unknown }).file;
  return typeof file === "string" && (error.name === "UserModuleError" || (typeof code === "string" && code.startsWith("USER_MODULE_")));
}

export function unwrapCauseChain(error: unknown): Error[] {
  const chain: Error[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 8 && current instanceof Error; depth += 1) {
    chain.push(current);
    current = (current as { cause?: unknown }).cause;
  }
  return chain;
}

function isInternalFramePath(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, "/");
  return (
    normalized.startsWith("node:") ||
    normalized.includes("/node_modules/") ||
    normalized.includes("/packages/cinecode/dist/") ||
    normalized.includes("/packages/cinecode/dist-test/") ||
    normalized.includes("/packages/cinecode/src/")
  );
}

function normalizePathSafe(filePath: string): string {
  try {
    return resolve(filePath).toLowerCase();
  } catch { // Note: handled: keep raw lowercase on malformed path
    return filePath.toLowerCase();
  }
}

function parseV8CaretColumn(lines: readonly string[], startIndex: number): number | undefined {
  for (let offset = 1; offset <= 3 && startIndex + offset < lines.length; offset += 1) {
    const candidate = lines[startIndex + offset]!;
    const match = candidate.match(/^(\s*)\^+$/);
    if (match) return match[1]!.length + 1;
  }
  return undefined;
}

export function parseStackLocation(stack: string | undefined, preferredFile?: string): ErrorLocation {
  if (!stack) return {};
  const lines = stack.split(/\r?\n/);
  const candidates: { file: string; line: number; column?: number; internal: boolean; matchesPreferred: boolean }[] = [];
  const preferredNorm = preferredFile ? normalizePathSafe(preferredFile) : undefined;

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i]!;
    let filePath: string | undefined;
    let lineStr: string | undefined;
    let colStr: string | undefined;

    const urlMatch = rawLine.match(FILE_URL_FRAME);
    if (urlMatch) {
      filePath = urlMatch[1]!;
      try {
        filePath = fileURLToPath(filePath);
      } catch { // Note: handled: preserve raw URL string if fileURLToPath fails
      }
      lineStr = urlMatch[2];
      colStr = urlMatch[3];
    } else if (!rawLine.includes("file://")) {
      const osMatch = rawLine.match(OS_PATH_FRAME);
      if (osMatch) {
        filePath = osMatch[1]!;
        lineStr = osMatch[2];
        colStr = osMatch[3];
      }
    }

    if (!filePath || !lineStr) continue;
    const line = Number.parseInt(lineStr, 10);
    if (!Number.isInteger(line) || line < 1) continue;
    const column = colStr ? Number.parseInt(colStr, 10) : parseV8CaretColumn(lines, i);
    const matchesPreferred = preferredNorm !== undefined && normalizePathSafe(filePath) === preferredNorm;
    candidates.push({
      file: filePath,
      line,
      column,
      internal: isInternalFramePath(filePath),
      matchesPreferred,
    });
  }

  if (candidates.length === 0) return {};
  const exact = candidates.find((c) => c.matchesPreferred);
  if (exact) return { file: exact.file, line: exact.line, column: exact.column };
  const userFrame = candidates.find((c) => !c.internal);
  if (userFrame) return { file: userFrame.file, line: userFrame.line, column: userFrame.column };
  return {};
}

export function extractUserModuleLocation(error: unknown, fallbackFile?: string): ErrorLocation | undefined {
  const chain = unwrapCauseChain(error);
  const coded = chain.find((entry): entry is CinecodeError => isCinecodeError(entry) && Boolean(entry.location?.file));
  const userErr = chain.find((entry): entry is UserModuleLikeError => isUserModuleLikeError(entry));
  const existing = coded?.location;
  const preferredFile = existing?.file ?? userErr?.file ?? fallbackFile;

  if (existing?.file && existing.line !== undefined) {
    return existing;
  }

  for (let i = chain.length - 1; i >= 0; i -= 1) {
    const parsed = parseStackLocation(chain[i]!.stack ?? chain[i]!.message, preferredFile);
    if (parsed.file && parsed.line !== undefined) {
      return {
        ...existing,
        file: parsed.file,
        line: parsed.line,
        column: parsed.column,
      };
    }
  }

  if (existing) return existing;
  return preferredFile ? { file: preferredFile } : undefined;
}

function hasSyntaxCause(chain: readonly Error[]): boolean {
  return chain.some((entry) => {
    if (entry instanceof SyntaxError || entry.name === "SyntaxError") return true;
    const code = (entry as { code?: unknown }).code;
    return (
      code === "ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX" ||
      code === "ERR_UNKNOWN_FILE_EXTENSION" ||
      code === "USER_MODULE_UNSUPPORTED_SYNTAX"
    );
  });
}

export function resolveUserModuleErrorCode(error: { readonly code?: string; readonly cause?: unknown }): ErrorCode {
  if (error.code === "USER_MODULE_UNSUPPORTED_SYNTAX") return ErrorCode.CC1006;
  if (error.code === "USER_MODULE_NOT_FOUND" || error.code === "USER_MODULE_IMPORT_NOT_FOUND") return ErrorCode.CC1009;
  const chain = unwrapCauseChain(error);
  if (hasSyntaxCause(chain)) return ErrorCode.CC1006;
  return ErrorCode.CC1010;
}

export function cleanStackTrace(stack: string | undefined, maxFrames = 12): string | undefined {
  if (!stack) return undefined;
  const lines = stack.split(/\r?\n/);
  const filtered = lines.filter((line, index) => {
    if (index === 0) return true;
    if (/^\s*at\s+/.test(line)) {
      return !line.includes("node:internal/") && !line.includes("node:diagnostics_channel");
    }
    return true;
  });
  return filtered.slice(0, maxFrames + 1).join("\n");
}

function attachCodeFrame(error: CinecodeError): CinecodeError {
  if (error.codeFrame === undefined && error.location?.file && error.location.line !== undefined) {
    const frame = extractCodeFrame(error.location.file, error.location.line, error.location.column, { color: false });
    if (frame) error.codeFrame = frame;
  }
  return error;
}

/** Maps any UserModuleError or loader throw into a canonical CinecodeError with location and code-frame. */
export function mapUserModuleError(error: unknown, fallbackFile?: string): CinecodeError {
  if (isCinecodeError(error)) {
    const loc = extractUserModuleLocation(error, fallbackFile);
    if (loc && (!error.location?.file || error.location.line === undefined)) {
      error.location = { ...error.location, ...loc };
    }
    return attachCodeFrame(error);
  }

  const chain = unwrapCauseChain(error);
  const userErr = chain.find((entry): entry is UserModuleLikeError => isUserModuleLikeError(entry));
  const rootCause = chain[chain.length - 1] ?? error;
  const location = extractUserModuleLocation(error, userErr?.file ?? fallbackFile);
  const file = location?.file ?? userErr?.file ?? fallbackFile ?? "<unknown>";
  const code = resolveUserModuleErrorCode(userErr ?? { cause: error });
  const detail = rootCause instanceof Error ? rootCause.message : String(error);

  if (code === ErrorCode.CC1006) {
    const fixHint = userErr?.code === "USER_MODULE_UNSUPPORTED_SYNTAX"
      ? "Use erasable TypeScript syntax: no enums, namespaces, parameter properties or decorators."
      : "Fix the syntax error at the highlighted location and rerun.";
    return attachCodeFrame(
      createError(ErrorCode.CC1006, { path: file, reason: detail }, { location, fixHint, cause: rootCause }),
    );
  }

  if (code === ErrorCode.CC1009) {
    const isImportMissing = userErr?.code === "USER_MODULE_IMPORT_NOT_FOUND";
    const pathParam = isImportMissing ? `${file} (${detail})` : file;
    const fixHint = isImportMissing
      ? "Verify the imported module path and extension (.js or .ts) exist inside the project."
      : undefined;
    return attachCodeFrame(
      createError(ErrorCode.CC1009, { path: pathParam }, { location, fixHint, cause: rootCause }),
    );
  }

  return attachCodeFrame(
    createError(
      ErrorCode.CC1010,
      { path: file, reason: detail },
      {
        location,
        fixHint: "Inspect the module error and rerun with `--verbose` for the cleaned stack trace.",
        cause: rootCause,
      },
    ),
  );
}
