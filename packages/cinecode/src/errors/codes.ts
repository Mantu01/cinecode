import { ErrorCode } from "./code-enum.js";
export { ErrorCode } from "./code-enum.js";
import { ErrorMessages, FIX_HINTS } from "./catalog.js";
export { ErrorMessages, FIX_HINTS } from "./catalog.js";
export { formatError, categorizeError } from "./format.js";

export interface ErrorLocation {
  file?: string;
  line?: number;
  column?: number;
  clip?: string;
  track?: string;
  time?: string;
}

export interface CinecodeError extends Error {
  code: ErrorCode;
  location?: ErrorLocation;
  fixHint?: string;
  codeFrame?: string;
  severity: "error" | "warning";
  cause?: unknown;
}

export interface ErrorOptions {
  readonly location?: ErrorLocation;
  readonly fixHint?: string;
  readonly codeFrame?: string;
  readonly severity?: "error" | "warning";
  readonly cause?: unknown;
}

export function createError(
  code: ErrorCode,
  params: Record<string, string | number> = {},
  options: ErrorOptions = {},
): CinecodeError {
  let message = ErrorMessages[code] ?? "Unknown error";
  if (code === ErrorCode.CC1001) {
    if (params.key) {
      message = `Configuration missing required key: ${params.key}`;
    } else {
      message = `Configuration missing required key${params.reason ? `: ${params.reason}` : ""}`;
    }
  } else {
    const consumed = new Set<string>();
    message = message.replace(/\{([a-zA-Z0-9_]+)\}/g, (token, key: string) => {
      if (!Object.prototype.hasOwnProperty.call(params, key) || params[key] === undefined) {
        return token;
      }
      consumed.add(key);
      return String(params[key]);
    });
    const detailRaw = !consumed.has("reason") && params.reason !== undefined
      ? String(params.reason)
      : !consumed.has("details") && params.details !== undefined
        ? String(params.details)
        : undefined;
    if (
      detailRaw &&
      detailRaw.length > 0 &&
      (code === ErrorCode.CC1008 || code === ErrorCode.CC1013 || code === ErrorCode.CC4003 || code === ErrorCode.CC4004)
    ) {
      message = `${message} (${detailRaw})`;
    }
  }

  const error = new Error(message, options.cause === undefined ? undefined : { cause: options.cause }) as CinecodeError;
  error.code = code;
  error.location = options.location;
  error.fixHint = options.fixHint ?? FIX_HINTS[code];
  if (options.codeFrame !== undefined) error.codeFrame = options.codeFrame;
  error.severity = options.severity ?? "error";
  return error;
}

export function isCinecodeError(error: unknown): error is CinecodeError {
  const code = error instanceof Error ? (error as { code?: unknown }).code : undefined;
  return typeof code === "string" && /^CC\d{4}$/.test(code);
}
