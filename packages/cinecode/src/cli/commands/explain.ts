import { createError, ErrorCode, ErrorMessages, FIX_HINTS } from "../../errors/index.js";
import { runReport } from "../output/run-report.js";

export async function explainCommand(codeInput?: string): Promise<void> {
  if (!codeInput || !codeInput.trim()) {
    throw createError(ErrorCode.CC0001, {
      reason: "explain requires an error code (e.g. cinecode explain CC4012)",
    });
  }
  const normalized = codeInput.trim().toUpperCase();
  const message = (ErrorMessages as Record<string, string>)[normalized];
  if (!message) {
    throw createError(ErrorCode.CC1014, {
      option: "code",
      value: codeInput,
      expected: "a valid CCxxxx error code",
    });
  }
  const fixHint = (FIX_HINTS as Record<string, string>)[normalized] ?? "Check the error code reference for details.";
  const docs = `docs/error-codes.md#${normalized.toLowerCase()}`;

  runReport.result({ code: normalized, message, fixHint, docs });
  if (!runReport.isMachine()) {
    runReport.diagnostic(`error[${normalized}]: ${message}`);
    runReport.diagnostic(`  hint: ${fixHint}`);
    runReport.diagnostic(`  docs: ${docs}`);
  }
}
