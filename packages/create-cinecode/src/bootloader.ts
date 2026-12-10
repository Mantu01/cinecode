import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const BEGIN_MARKER = "<!-- BEGIN:cinecode-agent-rules -->";
const END_MARKER = "<!-- END:cinecode-agent-rules -->";

const LEGACY_GUIDE_PATTERN =
  /^# Cinecode Project Agent Guide\r?\n[\s\S]*?- Never fabricate placeholder assets; use `cinecode:media` or procedural shapes\/solids\.[^\r\n]*\r?\n?/gm;

const MARKER_BLOCK_PATTERN =
  /<!-- BEGIN:cinecode-agent-rules -->[\s\S]*?<!-- END:cinecode-agent-rules -->/g;

function extractManagedBlock(content: string): string {
  const match = content.match(MARKER_BLOCK_PATTERN);
  return match?.[0] ?? content.trim();
}

/** Checks whether the target project opted out of managed agent bootloader injection. */
export function isTargetBootloaderOptedOut(targetDir: string): boolean {
  const pkgPath = join(targetDir, "package.json");
  if (!existsSync(pkgPath)) return false;
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { cinecode?: { agentRules?: unknown } };
    return pkg.cinecode?.agentRules === false;
  } catch {
    return false;
  }
}

/** Merges the managed AGENTS.md bootloader block cleanly into an existing AGENTS.md without clobbering user rules. */
export function mergeBootloaderContent(existingContent: string, templateContent: string): string {
  const managedBlock = extractManagedBlock(templateContent);
  const normalized = existingContent.replace(/\r\n/g, "\n").replace(LEGACY_GUIDE_PATTERN, "").replace(/^\n+/, "");
  const matches = [...normalized.matchAll(MARKER_BLOCK_PATTERN)];
  if (matches.length === 0) {
    const trimmed = normalized.trim();
    return trimmed.length === 0 ? `${managedBlock}\n` : `${managedBlock}\n\n${trimmed}\n`;
  }
  let replacedFirst = false;
  const merged = normalized.replace(MARKER_BLOCK_PATTERN, () => {
    if (!replacedFirst) {
      replacedFirst = true;
      return managedBlock;
    }
    return "";
  });
  return `${merged.replace(/\n{3,}/g, "\n\n").trim()}\n`;
}

export { BEGIN_MARKER, END_MARKER };
