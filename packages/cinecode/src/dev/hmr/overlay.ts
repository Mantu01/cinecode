import { fileURLToPath } from "node:url";
import { isCinecodeError } from "../../errors/index.js";
import { UserModuleError } from "../../loader/index.js";
import { PROTOCOL_VERSION } from "../protocol.js";

export interface ErrorOverlayPayload {
  readonly type: "error:overlay";
  readonly version: number;
  readonly code: string;
  readonly message: string;
  readonly path?: string;
  readonly file?: string;
  readonly line?: number;
  readonly column?: number;
  readonly location?: { readonly file?: string; readonly line?: number; readonly column?: number };
  readonly fixHint?: string;
}

function parseStackLocation(stack: string | undefined): { file?: string; line?: number; column?: number } {
  if (!stack) return {};
  for (const rawLine of stack.split("\n")) {
    const fileUrlMatch = rawLine.match(/(file:\/\/[^\s:)]+):(\d+)(?::(\d+))?/);
    if (fileUrlMatch) {
      let filePath = fileUrlMatch[1]!;
      try {
        filePath = fileURLToPath(filePath);
      // Note: handled: keep raw path if URL decoding fails
      } catch {
        // Note: fallback to matched string
      }
      return {
        file: filePath,
        line: Number.parseInt(fileUrlMatch[2]!, 10),
        column: fileUrlMatch[3] ? Number.parseInt(fileUrlMatch[3], 10) : undefined,
      };
    }
    const osPathMatch = rawLine.trim().match(/^((?:[a-zA-Z]:[\\/]|\/)[^:\n]+?\.(?:[cm]?[tj]sx?|json)):(\d+)(?::(\d+))?/);
    if (osPathMatch) {
      return {
        file: osPathMatch[1]!,
        line: Number.parseInt(osPathMatch[2]!, 10),
        column: osPathMatch[3] ? Number.parseInt(osPathMatch[3], 10) : undefined,
      };
    }
  }
  return {};
}

function resolveUserModuleCode(err: UserModuleError): string {
  if (err.code === "USER_MODULE_UNSUPPORTED_SYNTAX") return "CC1006";
  if (err.code === "USER_MODULE_NOT_FOUND" || err.code === "USER_MODULE_IMPORT_NOT_FOUND") return "CC1009";
  if (err.cause instanceof SyntaxError) return "CC1006";
  return "CC1010";
}

function unwrapCauseChain(error: unknown): Error[] {
  const chain: Error[] = [];
  let curr: unknown = error;
  for (let depth = 0; depth < 6 && curr instanceof Error; depth += 1) {
    chain.push(curr);
    curr = (curr as { cause?: unknown }).cause;
  }
  return chain;
}

/** Converts any HMR/loader/validation error into a structured ErrorOverlayPayload. */
export function toErrorOverlay(error: unknown, fallbackFile?: string): ErrorOverlayPayload {
  const chain = unwrapCauseChain(error);
  const userErr = chain.find((e): e is UserModuleError => e instanceof UserModuleError);

  let code = "CC1010";
  let fixHint: string | undefined = "Fix the syntax or runtime error and save again.";
  let locFile: string | undefined;
  let line: number | undefined;
  let column: number | undefined;

  if (isCinecodeError(error)) {
    code = error.code;
    fixHint = error.fixHint ?? fixHint;
    locFile = error.location?.file;
    line = error.location?.line;
    column = error.location?.column;
  }
  if (userErr) {
    if (!isCinecodeError(error) || code === "CC1010") code = resolveUserModuleCode(userErr);
    if (!locFile) locFile = userErr.file;
  }

  for (let i = chain.length - 1; i >= 0; i -= 1) {
    const parsed = parseStackLocation(chain[i]!.stack);
    if (parsed.file && (line === undefined || i > 0)) {
      locFile = parsed.file;
      line = parsed.line;
      column = parsed.column;
      break;
    }
  }

  const file = locFile ?? fallbackFile;
  const message = error instanceof Error ? error.message : String(error);

  return {
    type: "error:overlay",
    version: PROTOCOL_VERSION,
    code,
    message,
    path: file,
    file,
    line,
    column,
    location: { file, line, column },
    fixHint,
  };
}
