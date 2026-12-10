import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

function extractPlaceholders(message) {
  const matches = [...String(message).matchAll(/\{([a-zA-Z0-9_]+)\}/g)];
  return [...new Set(matches.map((m) => m[1]))];
}

/** Extracts normalized CCxxxx error catalog from compiled error and exit-code modules. */
export async function extractErrorsContract(rootDir = repoRoot) {
  const emitDir = path.join(rootDir, "packages", "cinecode", "dist", "esm");
  const { ErrorCode, ErrorMessages, FIX_HINTS } = await import(pathToFileURL(path.join(emitDir, "errors", "index.js")).href);
  const { categorizeError } = await import(pathToFileURL(path.join(emitDir, "errors", "format.js")).href);
  const { EXIT_CODES, EXIT_CODE_MEANINGS, exitCodeForError } = await import(
    pathToFileURL(path.join(emitDir, "cli", "shared", "exit-codes.js")).href
  );

  const exitNameByCode = new Map(Object.entries(EXIT_CODES).map(([name, num]) => [num, name]));
  const codes = Object.values(ErrorCode).sort();

  const errors = codes.map((code) => {
    const message = ErrorMessages[code] ?? "";
    const fixHint = FIX_HINTS[code] ?? "";
    const exitCode = exitCodeForError(code);
    const exitName = exitNameByCode.get(exitCode) ?? "runtime";
    return {
      code,
      slug: code.toLowerCase(),
      docPath: `messages/${code.toLowerCase()}.md`,
      category: categorizeError(code),
      exitCode,
      exitName,
      exitMeaning: EXIT_CODE_MEANINGS[exitName] ?? "",
      message,
      fixHint,
      placeholders: extractPlaceholders(message),
    };
  });

  return {
    count: errors.length,
    errors,
  };
}
