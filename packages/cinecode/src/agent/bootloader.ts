import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { writeFileAtomicSync } from "../shared/atomic-fs.js";

export const AGENT_BOOTLOADER_BEGIN = "<!-- BEGIN:cinecode-agent-rules -->";
export const AGENT_BOOTLOADER_END = "<!-- END:cinecode-agent-rules -->";
export const AGENT_BOOTLOADER_MAX_TOKENS = 120;

export const AGENT_BOOTLOADER_BLOCK = [
  AGENT_BOOTLOADER_BEGIN,
  "Docs match your installed `cinecode` version. Find `<docs>`:",
  '`node -p "require(\'path\').dirname(require.resolve(\'cinecode/package.json\'))+\'/dist/docs\'"`',
  "Lookup (3 hops): 1) `<docs>/llms.txt` or `<docs>/index.md` -> 2) section/topic or `cinecode explain <CCxxxx>` -> 3) single leaf (`<=1500` tokens). Opt out: `agentRules: false`.",
  AGENT_BOOTLOADER_END,
].join("\n");

export interface AgentBootloaderOptions {
  readonly agentRules?: boolean;
  readonly fileName?: string;
}

export interface AgentBootloaderResult {
  readonly path: string;
  readonly changed: boolean;
  readonly created: boolean;
  readonly skipped: boolean;
  readonly reason?: "opt-out";
  readonly tokens: number;
}

const LEGACY_GUIDE_PATTERN =
  /^# Cinecode Project Agent Guide\r?\n[\s\S]*?- Never fabricate placeholder assets; use `cinecode:media` or procedural shapes\/solids\.[^\r\n]*\r?\n?/gm;

const MARKER_BLOCK_PATTERN =
  /<!-- BEGIN:cinecode-agent-rules -->[\s\S]*?<!-- END:cinecode-agent-rules -->/g;

const CONFIG_CANDIDATES = [
  "cinecode.json",
  "cinecode.config.ts",
  "cinecode.config.js",
  "cinecode.config.mjs",
  "cinecode.config.cjs",
  "cinecode.config.mts",
  "cinecode.config.cts",
] as const;

/** Estimates LLM tokens using the repo standard ceil(utf8Bytes / 4) rule. */
export function estimateTokens(text: string): number {
  return Math.ceil(Buffer.byteLength(text, "utf8") / 4);
}

/** Strips legacy unmanaged Cinecode agent guide blocks while keeping surrounding user rules. */
export function stripLegacyAgentTemplate(content: string): string {
  return content.replace(LEGACY_GUIDE_PATTERN, "").replace(/^\r?\n+/, (lead) => (lead.length > 0 ? "\n" : ""));
}

/** Checks whether agent bootloader injection is opted out via options, config, or package.json. */
export function isAgentRulesOptedOut(projectRoot: string, options: AgentBootloaderOptions = {}): boolean {
  if (options.agentRules === false) return true;
  if (options.agentRules === true) return false;

  const pkgPath = join(projectRoot, "package.json");
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { cinecode?: { agentRules?: unknown } };
      if (pkg.cinecode?.agentRules === false) return true;
    } catch {
      // Note: unreadable package.json does not count as an explicit opt-out
    }
  }

  for (const name of CONFIG_CANDIDATES) {
    const file = join(projectRoot, name);
    if (!existsSync(file)) continue;
    try {
      const text = readFileSync(file, "utf8");
      if (name === "cinecode.json") {
        const parsed = JSON.parse(text) as { agentRules?: unknown };
        if (parsed.agentRules === false) return true;
      } else if (/(?:^|[,{\s])["']?agentRules["']?\s*:\s*false\b/.test(text)) {
        return true;
      }
    } catch {
      // Note: unreadable config is left to config validation
    }
  }

  return false;
}

/** Renders updated AGENTS.md content with one idempotent managed bootloader block. */
/** Returns the managed marker block from a template, or the trimmed template when it has none. */
export function extractManagedBlock(content: string): string {
  const match = content.match(MARKER_BLOCK_PATTERN);
  return match?.[0] ?? content.trim();
}

/** Merges one managed block into existing content, keeping user rules and dropping legacy or duplicate blocks. */
export function mergeManagedBlock(existingContent: string | null, managedBlock: string): string {
  if (existingContent === null) return `${managedBlock}\n`;

  const newline = existingContent.includes("\r\n") && !existingContent.includes("\n") ? "\r\n" : "\n";
  const normalized = existingContent.replace(/\r\n/g, "\n");
  const withoutLegacy = stripLegacyAgentTemplate(normalized);
  const matches = [...withoutLegacy.matchAll(MARKER_BLOCK_PATTERN)];

  if (matches.length === 0) {
    const trimmed = withoutLegacy.trim();
    if (trimmed.length === 0) return `${managedBlock}\n`;
    return `${managedBlock}\n\n${trimmed}\n`;
  }

  // Note: replace the first marker block in place and remove any duplicate marker blocks
  let replacedFirst = false;
  let updated = withoutLegacy.replace(MARKER_BLOCK_PATTERN, () => {
    if (!replacedFirst) {
      replacedFirst = true;
      return managedBlock;
    }
    return "";
  });

  updated = updated.replace(/\n{3,}/g, "\n\n").trim();
  const out = `${updated}\n`;
  return newline === "\r\n" ? out.replace(/\n/g, "\r\n") : out;
}

/** Idempotently injects or updates the managed Cinecode bootloader block inside AGENTS.md. */

/** Renders updated AGENTS.md content with one idempotent managed bootloader block. */
export function renderBootloaderDocument(existingContent: string | null): string {
  return mergeManagedBlock(existingContent, AGENT_BOOTLOADER_BLOCK);
}

export function upsertAgentBootloader(
  projectRoot: string,
  options: AgentBootloaderOptions = {},
): AgentBootloaderResult {
  const root = resolve(projectRoot);
  const targetPath = join(root, options.fileName ?? "AGENTS.md");
  const tokens = estimateTokens(AGENT_BOOTLOADER_BLOCK);

  if (isAgentRulesOptedOut(root, options)) {
    return { path: targetPath, changed: false, created: false, skipped: true, reason: "opt-out", tokens };
  }

  const existed = existsSync(targetPath);
  const existing = existed ? readFileSync(targetPath, "utf8") : null;
  const next = renderBootloaderDocument(existing);

  if (existing !== null && existing === next) {
    return { path: targetPath, changed: false, created: false, skipped: false, tokens };
  }

  writeFileAtomicSync(targetPath, next);
  return { path: targetPath, changed: true, created: !existed, skipped: false, tokens };
}
