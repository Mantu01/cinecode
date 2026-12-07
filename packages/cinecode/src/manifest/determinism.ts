import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { MainManifest } from "../core/types/index.js";
import { createError, ErrorCode, type CinecodeError } from "../errors/index.js";
import { scanSourceForNonDeterminism } from "../core/validation/index.js";
import { resolveUserModule } from "../loader/index.js";

const IMPORT_SPECIFIER_RE =
  /(?:import|export)\s+(?:(?:[^"'\n]+from\s+)?["'](\.[^"']+)["']|["'](\.[^"']+)["'])|import\s*\(\s*["'](\.[^"']+)["']\s*\)|require\s*\(\s*["'](\.[^"']+)["']\s*\)/g;

function resolveLocalImport(sourceFile: string, specifier: string, rootDir: string): string | undefined {
  if (!specifier.startsWith(".")) return undefined;
  const base = resolve(dirname(sourceFile), specifier);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.js`,
    `${base}.mjs`,
    `${base}.tsx`,
    `${base}.jsx`,
    join(base, "index.ts"),
    join(base, "index.js"),
    join(base, "index.mjs"),
  ];
  for (const cand of candidates) {
    if (existsSync(cand) && statSync(cand).isFile()) {
      const rel = relative(rootDir, cand);
      if (!rel.startsWith("..") && !isAbsolute(rel) && !cand.includes("node_modules")) return cand;
    }
  }
  return undefined;
}

/** Expands authored seed modules across relative local imports inside the project root. */
export function collectDeterminismTargets(seeds: Iterable<string>, rootDir: string): string[] {
  const visited = new Set<string>();
  const queue = [...seeds];
  while (queue.length > 0) {
    const file = queue.shift()!;
    if (visited.has(file)) continue;
    visited.add(file);
    let source: string;
    try {
      source = readFileSync(file, "utf-8");
    // Note: handled: item is non-essential and skipped
    } catch {
      continue;
    }
    IMPORT_SPECIFIER_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = IMPORT_SPECIFIER_RE.exec(source)) !== null) {
      const spec = match[1] || match[2] || match[3] || match[4];
      if (!spec) continue;
      const resolved = resolveLocalImport(file, spec, rootDir);
      if (resolved && !visited.has(resolved)) queue.push(resolved);
    }
  }
  return [...visited];
}

const scanned = new Map<string, readonly CinecodeError[]>();

/** Same module identity (path + size + mtime) never scans twice in one process. */
function identity(file: string): string {
  try {
    const stats = statSync(file);
    return `${file}:${stats.size}:${stats.mtimeMs}`;
  // Note: handled: documented fallback value
  } catch {
    return file;
  }
}

export function scanAuthoredModule(file: string, rootDir: string): readonly CinecodeError[] {
  const resolved = resolveUserModule(file, rootDir);
  const key = identity(resolved);
  const cached = scanned.get(key);
  if (cached) return cached;

  let source: string;
  try {
    source = readFileSync(resolved, "utf-8");
  // Note: handled: documented empty result fallback
  } catch {
    return [];
  }
  const errors = scanSourceForNonDeterminism(source, resolved).map((issue) =>
    createError(
      ErrorCode.CC3005,
      { context: resolved, function: /"([^"]+)"/.exec(issue.message)?.[1] ?? "unknown" },
      { location: issue.position ?? { file: resolved }, fixHint: issue.hint },
    ),
  );
  scanned.set(key, errors);
  return errors;
}

/** Fails a load before frame one when authored code calls a non-deterministic API. */
export function assertDeterministicAuthoredModules(
  manifest: MainManifest,
  entryPath: string,
  rootDir: string,
): void {
  const targets = [entryPath];
  for (const collection of [manifest.images, manifest.audio, manifest.scenes, manifest.timelines]) {
    for (const entry of collection ?? []) {
      if (entry.file) targets.push(resolveUserModule(entry.file, rootDir));
    }
  }
  const errors = [...new Set(targets)].flatMap((file) => scanAuthoredModule(file, rootDir));
  if (errors.length === 0) return;
  (errors[0] as { issues?: readonly unknown[] }).issues = errors;
  throw errors[0];
}
