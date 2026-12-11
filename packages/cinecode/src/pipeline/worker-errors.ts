import {
  createError,
  FIX_HINTS,
  isCinecodeError,
  isUserModuleLikeError,
  mapUserModuleError,
  type CinecodeError,
  type ErrorLocation,
} from "../errors/index.js";
import { ErrorCode } from "../errors/code-enum.js";

export interface SerializedCinecodeWorkerError {
  readonly isCinecodeError: true;
  readonly code: string;
  readonly name?: string;
  readonly message: string;
  readonly fixHint?: string;
  readonly location?: ErrorLocation;
  readonly codeFrame?: string;
  readonly severity?: "error" | "warning";
  readonly stack?: string;
  readonly causeMessage?: string;
}

export interface PlainSerializedWorkerError {
  readonly isCinecodeError: false;
  readonly name?: string;
  readonly message: string;
  readonly stack?: string;
  readonly causeMessage?: string;
}

export type SerializedWorkerError = SerializedCinecodeWorkerError | PlainSerializedWorkerError;

function extractCauseMessage(cause: unknown): string | undefined {
  if (cause === undefined) return undefined;
  return cause instanceof Error ? cause.message : String(cause);
}

/** Serializes any Error or CinecodeError cleanly across worker_threads message channels. */
export function serializeWorkerError(error: unknown): SerializedWorkerError {
  const normalized = isUserModuleLikeError(error) ? mapUserModuleError(error) : error;
  if (isCinecodeError(normalized)) {
    const causeMessage = extractCauseMessage(normalized.cause);
    return {
      isCinecodeError: true,
      code: normalized.code,
      name: normalized.name,
      message: normalized.message,
      fixHint: normalized.fixHint,
      location: normalized.location ? { ...normalized.location } : undefined,
      ...(normalized.codeFrame !== undefined ? { codeFrame: normalized.codeFrame } : {}),
      severity: normalized.severity,
      stack: normalized.stack,
      ...(causeMessage !== undefined ? { causeMessage } : {}),
    };
  }
  if (normalized instanceof Error) {
    const causeMessage = extractCauseMessage(normalized.cause);
    return {
      isCinecodeError: false,
      name: normalized.name,
      message: normalized.message,
      stack: normalized.stack,
      ...(causeMessage !== undefined ? { causeMessage } : {}),
    };
  }
  return { isCinecodeError: false, message: String(normalized) };
}

/** Rehydrates a serialized worker error back into a CinecodeError or Error on the coordinator thread. */
export function deserializeWorkerError(
  payload: unknown,
  fallback?: { readonly code: ErrorCode; readonly params?: Readonly<Record<string, string | number>> },
): Error {
  if (payload instanceof Error) return payload;
  if (payload && typeof payload === "object") {
    const record = payload as Partial<SerializedWorkerError>;
    if (record.isCinecodeError === true && typeof record.code === "string" && /^CC\d{4}$/.test(record.code)) {
      const code = record.code as ErrorCode;
      const cause = record.causeMessage ? new Error(record.causeMessage) : undefined;
      const rehydrated = new Error(record.message ?? "Worker error", cause ? { cause } : undefined) as CinecodeError;
      if (record.name) rehydrated.name = record.name;
      rehydrated.code = code;
      rehydrated.fixHint = record.fixHint ?? FIX_HINTS[code];
      rehydrated.location = record.location;
      if (record.codeFrame !== undefined) rehydrated.codeFrame = record.codeFrame;
      rehydrated.severity = record.severity ?? "error";
      if (record.stack) rehydrated.stack = record.stack;
      return rehydrated;
    }
    const msg = typeof record.message === "string" ? record.message : "Unknown worker error";
    const cause = record.causeMessage ? new Error(record.causeMessage) : undefined;
    if (fallback) {
      return createError(fallback.code, { ...(fallback.params ?? {}), reason: msg }, { cause });
    }
    const err = new Error(msg, cause ? { cause } : undefined);
    if (record.name) err.name = record.name;
    if (record.stack) err.stack = record.stack;
    return err;
  }
  const message = typeof payload === "string" ? payload : String(payload ?? "Unknown worker error");
  if (fallback) {
    return createError(fallback.code, { ...(fallback.params ?? {}), reason: message });
  }
  return new Error(message);
}
