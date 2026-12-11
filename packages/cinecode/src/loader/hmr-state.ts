import { fileURLToPath } from "node:url";
import { canonicalPath } from "./resolve-specifier.js";

export const VIRTUAL_MEDIA_URL = "cinecode-media://virtual";

export interface TransitiveInvalidationResult {
  readonly invalidatedFiles: readonly string[];
  readonly maxGeneration: number;
  readonly totalSwaps: number;
}

const moduleVersions = new Map<string, number>();
const reverseDeps = new Map<string, Set<string>>();
const canonicalByLower = new Map<string, string>();
let hmrSwapCount = 0;

function stripQueryAndHash(raw: string): string {
  const idx = raw.search(/[?#]/);
  return idx === -1 ? raw : raw.slice(0, idx);
}

/** Normalizes a module path or virtual specifier to its canonical HMR tracking key. */
export function normalizeHmrTarget(target: string): string {
  if (target === VIRTUAL_MEDIA_URL || target.startsWith(`${VIRTUAL_MEDIA_URL}?`) || target.startsWith(`${VIRTUAL_MEDIA_URL}#`)) {
    return VIRTUAL_MEDIA_URL;
  }
  const clean = target.startsWith("file://") ? fileURLToPath(stripQueryAndHash(target)) : stripQueryAndHash(target);
  const canonical = canonicalPath(clean);
  if (process.platform === "win32" || process.platform === "darwin") {
    const lower = canonical.toLowerCase();
    const known = canonicalByLower.get(lower);
    if (known) return known;
    canonicalByLower.set(lower, canonical);
  }
  return canonical;
}

export function recordReverseDep(childPath: string, parentPath: string): void {
  const child = normalizeHmrTarget(childPath);
  const parent = normalizeHmrTarget(parentPath);
  if (child === parent) return;
  let parents = reverseDeps.get(child);
  if (!parents) {
    parents = new Set<string>();
    reverseDeps.set(child, parents);
  }
  parents.add(parent);
}

export function bumpModuleVersion(filePath: string): number {
  const key = normalizeHmrTarget(filePath);
  const next = (moduleVersions.get(key) ?? 0) + 1;
  moduleVersions.set(key, next);
  return next;
}

export function getModuleVersion(filePath: string): number {
  return moduleVersions.get(normalizeHmrTarget(filePath)) ?? 0;
}

export function getModuleVersionCount(): number {
  return moduleVersions.size;
}

export function getTrackedReverseDeps(): ReadonlyMap<string, ReadonlySet<string>>;
export function getTrackedReverseDeps(filePath: string): ReadonlySet<string>;
export function getTrackedReverseDeps(
  filePath?: string,
): ReadonlyMap<string, ReadonlySet<string>> | ReadonlySet<string> {
  if (filePath !== undefined) return reverseDeps.get(normalizeHmrTarget(filePath)) ?? new Set<string>();
  return reverseDeps;
}

/** Bumps HMR generations across changed files and all transitive importers via BFS. */
export function invalidateModuleTransitive(changedFiles: readonly string[]): TransitiveInvalidationResult {
  const visited = new Set<string>();
  const queue: string[] = [];
  for (const file of changedFiles) {
    const key = normalizeHmrTarget(file);
    if (!visited.has(key)) {
      visited.add(key);
      queue.push(key);
    }
  }
  const invalidatedFiles: string[] = [];
  let maxGeneration = 0;

  while (queue.length > 0) {
    const current = queue.shift()!;
    const gen = bumpModuleVersion(current);
    if (gen > maxGeneration) maxGeneration = gen;
    invalidatedFiles.push(current);
    const parents = reverseDeps.get(current);
    if (parents) {
      for (const parent of parents) {
        if (!visited.has(parent)) {
          visited.add(parent);
          queue.push(parent);
        }
      }
    }
  }
  if (invalidatedFiles.length > 0) hmrSwapCount += 1;
  return { invalidatedFiles, maxGeneration, totalSwaps: hmrSwapCount };
}

export function getHmrSwapCount(): number { return hmrSwapCount; }
export function resetHmrSwapCount(): void { hmrSwapCount = 0; }
export function clearTrackedModuleState(): void {
  moduleVersions.clear();
  reverseDeps.clear();
  canonicalByLower.clear();
  hmrSwapCount = 0;
}
