import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const cjsOs = require("node:os") as { homedir: () => string };

const ALIASES_ENV = "CINECODE_ALIASES";
const ALIAS_STORE = "cinecode.json";
const MAX_ALIAS_DEPTH = 3;

function readJsonAliases(file: string, nested = false): Record<string, string> {
  if (!fs.existsSync(file)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as { aliases?: unknown; cinecode?: { aliases?: unknown } };
    return aliasTable(nested ? parsed.cinecode?.aliases : parsed.aliases);
  // Note: handled: documented empty result fallback
  } catch {
    return {};
  }
}

export function loadLocalAliases(projectDir = process.cwd()): Record<string, string> {
  return {
    ...readJsonAliases(path.join(projectDir, "package.json"), true),
    ...readJsonAliases(path.join(projectDir, ALIAS_STORE), false),
  };
}

export function loadAliases(projectDir = process.cwd()): Record<string, string> {
  const home = cjsOs.homedir();
  return {
    ...readJsonAliases(path.join(home, ".cinecode", "config.json"), false),
    ...loadLocalAliases(projectDir),
  };
}

export function loadEnabledAliases(projectDir = process.cwd(), env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  return env[ALIASES_ENV] === "1" ? loadAliases(projectDir) : {};
}

function aliasTable(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object") return {};
  const table: Record<string, string> = {};
  for (const [name, expansion] of Object.entries(value as Record<string, unknown>)) {
    if (typeof expansion === "string" && expansion.trim() !== "") table[name] = expansion.trim();
  }
  return table;
}

export interface AliasResolution {
  readonly args: string[];
  readonly applied: readonly string[];
}

export function resolveAliases(
  args: readonly string[],
  aliases: Readonly<Record<string, string>> = {},
  isKnown: (name: string) => boolean = () => false,
  tokenIndex = 0,
): AliasResolution {
  const applied: string[] = [];
  const seen = new Set<string>();
  const result = [...args];
  for (let depth = 0; depth < MAX_ALIAS_DEPTH; depth += 1) {
    const first = result[tokenIndex];
    if (!first || first.startsWith("-") || seen.has(first) || isKnown(first)) break;
    const expansion = aliases[first];
    if (!expansion) break;
    const parts = expansion.split(/\s+/).filter(Boolean);
    applied.push(`${first} = ${expansion}`);
    if (parts.length === 0 || parts[0]!.startsWith("-")) break;
    seen.add(first);
    result.splice(tokenIndex, 1, ...parts);
  }
  return { args: result, applied };
}
