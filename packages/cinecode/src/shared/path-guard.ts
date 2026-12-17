import { isAbsolute, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** Case-insensitive filesystem platforms where path comparisons must fold case. */
export const CASE_INSENSITIVE_PATHS = process.platform === "win32" || process.platform === "darwin";

export function isCaseInsensitivePlatform(platform: NodeJS.Platform = process.platform): boolean {
  return platform === "win32" || platform === "darwin";
}

export function normalizeSeparators(filePath: string): string {
  return filePath.replace(/\\/g, "/");
}

/** Normalizes slashes to `/` and lowercases Windows drive prefixes (`C:\` -> `c:/`) for portable hashing. */
export function normalizePortablePath(filePath: string): string {
  return filePath.replace(/\\/g, "/").replace(/^([A-Za-z]):(?=\/|$)/, (_, drive: string) => `${drive.toLowerCase()}:`);
}

/** Normalizes CRLF line endings to LF so Windows checkouts hash identically to POSIX. */
export function normalizeTextLineEndings(text: string): string {
  return text.replace(/\r\n/g, "\n");
}

export function toNormalizedFileUrl(filePath: string): string {
  return pathToFileURL(resolve(filePath)).href;
}

function canonicalComparePath(filePath: string, caseInsensitive = CASE_INSENSITIVE_PATHS): string {
  const resolved = resolve(filePath);
  return caseInsensitive ? resolved.toLowerCase() : resolved;
}

/** True when `child` is `parent` itself or lives below it after normalisation. */
export function isPathInside(parent: string, child: string): boolean {
  const pNorm = canonicalComparePath(parent);
  const cNorm = canonicalComparePath(child);
  const rel = relative(pNorm, cNorm);
  return !rel.startsWith("..") && !isAbsolute(rel);
}

/** True only when `child` lives strictly below `parent`; segment based so `/a/src` never contains `/a/src-media`. */
export function containsPath(parent: string, child: string): boolean {
  const pNorm = canonicalComparePath(parent);
  const cNorm = canonicalComparePath(child);
  const rel = relative(pNorm, cNorm);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}
