import { dirname, extname, resolve } from "node:path";
import { canonicalPath } from "./resolve-specifier.js";

const CANDIDATE_EXTS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json"] as const;
const pendingByTarget = new Map<string, Set<string>>();

/** Computes canonical candidate file paths for an unresolved relative import specifier. */
export function resolveMissingImportCandidates(parentFile: string, specifier: string): readonly string[] {
  const clean = specifier.split(/[?#]/, 1)[0] ?? specifier;
  const base = resolve(dirname(parentFile), clean);
  const candidates = new Set<string>();
  const ext = extname(base);
  if (ext) {
    candidates.add(canonicalPath(base));
    if (ext === ".js" || ext === ".mjs" || ext === ".cjs") {
      const stem = base.slice(0, -ext.length);
      for (const tsExt of [".ts", ".tsx", ".mts", ".cts"]) {
        candidates.add(canonicalPath(`${stem}${tsExt}`));
      }
    }
  } else {
    for (const candidateExt of CANDIDATE_EXTS) {
      candidates.add(canonicalPath(`${base}${candidateExt}`));
      candidates.add(canonicalPath(resolve(base, `index${candidateExt}`)));
    }
  }
  return [...candidates];
}

/** Records that `importerFile` failed to resolve relative `specifier`. */
export function recordPendingImportWaiter(importerFile: string, specifier: string): void {
  const canonicalImporter = canonicalPath(importerFile);
  for (const target of resolveMissingImportCandidates(importerFile, specifier)) {
    let waiters = pendingByTarget.get(target);
    if (!waiters) {
      waiters = new Set<string>();
      pendingByTarget.set(target, waiters);
    }
    waiters.add(canonicalImporter);
  }
}

/** Consumes and returns all importers waiting on `createdFilePath`. */
export function consumePendingImportWaiters(createdFilePath: string): readonly string[] {
  const canonicalTarget = canonicalPath(createdFilePath);
  const waiters = pendingByTarget.get(canonicalTarget);
  if (!waiters || waiters.size === 0) return [];
  const result = [...waiters];
  pendingByTarget.delete(canonicalTarget);
  for (const [target, set] of pendingByTarget.entries()) {
    for (const imp of result) set.delete(imp);
    if (set.size === 0) pendingByTarget.delete(target);
  }
  return result;
}

export function getPendingImportTargetCount(): number {
  return pendingByTarget.size;
}

export function clearPendingImportWaiters(): void {
  pendingByTarget.clear();
}
