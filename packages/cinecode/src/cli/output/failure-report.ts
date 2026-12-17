import { CommanderError } from "commander";
import {
  createError,
  ErrorCode,
  FIX_HINTS,
  formatError,
  isCinecodeError,
  isUserModuleLikeError,
  mapUserModuleError,
  type CinecodeError,
} from "../../errors/index.js";
import { EXIT_CODES, ExitSignal, isCancellation, exitCodeForError } from "../../errors/exit-codes.js";
import { UsageError } from "../../errors/usage-error.js";
import type { Reporter } from "./reporter.js";
import type { MachineErrorRecord } from "./reporter-envelope.js";

export interface Failure {
  readonly exitCode: number;
  readonly error: MachineErrorRecord;
  readonly errorObject?: CinecodeError;
}

export function describeFailure(error: unknown): Failure {
  if (isCancellation(error)) {
    const coded = isCinecodeError(error)
      ? error
      : createError(ErrorCode.CC4003, { reason: error instanceof Error ? error.message : "operation cancelled" });
    return {
      exitCode: EXIT_CODES.cancelled,
      error: { code: coded.code, message: coded.message, fixHint: coded.fixHint },
      errorObject: coded,
    };
  }
  if (error instanceof ExitSignal) {
    const coded = createError(ErrorCode.CC9001, { reason: error.message });
    return { exitCode: error.exitCode, error: { code: coded.code, message: coded.message, fixHint: coded.fixHint }, errorObject: coded };
  }
  if (error instanceof CommanderError || error instanceof UsageError) {
    const rawMsg = error.message.replace(/^error:\s*/i, "");
    const coded = createError(ErrorCode.CC0001, { reason: rawMsg });
    return {
      exitCode: error instanceof CommanderError && error.exitCode === 0 ? EXIT_CODES.success : EXIT_CODES.usage,
      error: { code: coded.code, message: coded.message, fixHint: coded.fixHint },
      errorObject: coded,
    };
  }
  if (isCinecodeError(error)) {
    const enriched = mapUserModuleError(error);
    const rawIssues = (enriched as { issues?: readonly CinecodeError[] }).issues;
    return {
      exitCode: exitCodeForError(enriched.code),
      error: {
        code: enriched.code,
        message: enriched.message,
        path: enriched.location?.file,
        location: enriched.location,
        ...(enriched.codeFrame ? { codeFrame: enriched.codeFrame } : {}),
        fixHint: enriched.fixHint,
        cause: enriched.cause instanceof Error ? enriched.cause.message : undefined,
        issues: Array.isArray(rawIssues)
          ? rawIssues.map((issue) => ({ code: issue.code, message: issue.message, location: issue.location, fixHint: issue.fixHint }))
          : undefined,
      },
      errorObject: enriched,
    };
  }
  if (isUserModuleLikeError(error)) {
    const mapped = mapUserModuleError(error);
    return {
      exitCode: exitCodeForError(mapped.code),
      error: {
        code: mapped.code,
        message: mapped.message,
        path: mapped.location?.file,
        location: mapped.location,
        ...(mapped.codeFrame ? { codeFrame: mapped.codeFrame } : {}),
        fixHint: mapped.fixHint,
        cause: mapped.cause instanceof Error ? mapped.cause.message : undefined,
      },
      errorObject: mapped,
    };
  }
  const reason = error instanceof Error ? error.message : String(error);
  const wrapped = createError(ErrorCode.CC9001, { reason }, { cause: error });
  return { exitCode: EXIT_CODES.runtime, error: { code: wrapped.code, message: wrapped.message, fixHint: wrapped.fixHint, cause: reason }, errorObject: wrapped };
}

export function reportError(
  error: unknown,
  verbose: boolean,
  color: boolean,
  machine: boolean,
  reporter: Reporter,
): number {
  const failure = describeFailure(error);
  if (!machine) {
    const shaped = failure.errorObject ?? ({
      ...failure.error,
      severity: "error",
      fixHint: failure.error.fixHint ?? FIX_HINTS[ErrorCode.CC9001],
    } as CinecodeError);
    reporter.error(formatError(shaped, verbose, color));
  }
  const envelope = reporter.errorReport(failure.error, failure.exitCode);
  reporter.writeDocument(envelope);
  return failure.exitCode;
}
