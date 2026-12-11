import { UsageError } from "../shared/usage-error.js";

export interface ParsedSetOverride {
  readonly path: string;
  readonly value: unknown;
}

const FORBIDDEN_SEGMENTS = new Set(["__proto__", "constructor", "prototype"]);

function parseOverrideValue(rawValue: string): unknown {
  const trimmed = rawValue.trim();
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (trimmed === "null") return null;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (Number.isFinite(num)) return num;
  }
  if (trimmed.startsWith("{") || trimmed.startsWith("[") || (trimmed.startsWith('"') && trimmed.endsWith('"'))) {
    try {
      return JSON.parse(trimmed);
    } catch {
      if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
        throw new UsageError(`Invalid JSON value for --set: '${rawValue}'`);
      }
    }
  }
  return trimmed;
}

/** Parses one `--set path=value` CLI argument into a validated config path and typed value. */
export function parseSetOverride(entry: string): ParsedSetOverride {
  const eqIndex = entry.indexOf("=");
  if (eqIndex <= 0) {
    throw new UsageError(`Invalid --set syntax '${entry}'. Expected '<path=value>', e.g. '--set render.fps=60'.`);
  }
  const keyPath = entry.slice(0, eqIndex).trim();
  const rawValue = entry.slice(eqIndex + 1);
  if (!keyPath) {
    throw new UsageError(`Invalid --set syntax '${entry}'. Property path cannot be empty.`);
  }
  const segments = keyPath.split(".");
  for (const seg of segments) {
    if (!seg || FORBIDDEN_SEGMENTS.has(seg)) {
      throw new UsageError(`Invalid config path segment '${seg}' in '--set ${entry}'.`);
    }
  }
  return { path: keyPath, value: parseOverrideValue(rawValue) };
}

function clonePlainObject(input: unknown): Record<string, unknown> {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    return {};
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (Array.isArray(v)) {
      out[k] = v.map((item) => (item !== null && typeof item === "object" && !Array.isArray(item) ? clonePlainObject(item) : item));
    } else if (v !== null && typeof v === "object") {
      out[k] = clonePlainObject(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

const ALIAS_GROUPS: readonly (readonly string[])[] = [
  ["entry", "project.entry"],
  ["sourceDir", "project.sourceDir"],
  ["mediaDir", "project.mediaDir"],
  ["outputDir", "project.outputDir"],
  ["cacheDir", "project.cacheDir"],
  ["width", "video.width"],
  ["height", "video.height"],
  ["fps", "video.fps", "render.fps"],
  ["background", "video.background", "render.background"],
  ["duration", "defaultDuration", "video.defaultDuration"],
];

function deletePath(root: Record<string, unknown>, dottedPath: string): void {
  const parts = dottedPath.split(".");
  let cursor: Record<string, unknown> | undefined = root;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const next = cursor[parts[i]!];
    if (next === null || typeof next !== "object" || Array.isArray(next)) return;
    cursor = next as Record<string, unknown>;
  }
  delete cursor[parts[parts.length - 1]!];
}

function clearConflictingAliases(root: Record<string, unknown>, activePath: string): void {
  for (const group of ALIAS_GROUPS) {
    if (!group.includes(activePath)) continue;
    for (const aliasPath of group) {
      if (aliasPath !== activePath) deletePath(root, aliasPath);
    }
  }
}

/** Applies repeatable `--set path=value` overrides onto an authoring or normalized config copy. */
export function applySetOverrides(
  rawConfig: Record<string, unknown>,
  entries: readonly string[] | undefined,
): { readonly config: Record<string, unknown>; readonly overridePaths: string[] } {
  const cloned = clonePlainObject(rawConfig);
  if (!entries || entries.length === 0) {
    return { config: cloned, overridePaths: [] };
  }
  const overridePaths: string[] = [];
  for (const entry of entries) {
    const parsed = parseSetOverride(entry);
    clearConflictingAliases(cloned, parsed.path);
    const segments = parsed.path.split(".");
    let cursor: Record<string, unknown> = cloned;
    for (let i = 0; i < segments.length - 1; i += 1) {
      const seg = segments[i]!;
      const existing = cursor[seg];
      if (existing === null || typeof existing !== "object" || Array.isArray(existing)) {
        cursor[seg] = {};
      }
      cursor = cursor[seg] as Record<string, unknown>;
    }
    const leaf = segments[segments.length - 1]!;
    cursor[leaf] = parsed.value;
    overridePaths.push(parsed.path);
  }
  return { config: cloned, overridePaths };
}
