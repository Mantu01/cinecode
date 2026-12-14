import {
  AGENT_BOOTLOADER_BEGIN,
  AGENT_BOOTLOADER_END,
  extractManagedBlock,
  isAgentRulesOptedOut,
  mergeManagedBlock,
} from "cinecode/agent";

const BEGIN_MARKER = AGENT_BOOTLOADER_BEGIN;
const END_MARKER = AGENT_BOOTLOADER_END;

/** Checks whether the target project opted out of managed agent bootloader injection. */
export function isTargetBootloaderOptedOut(targetDir: string): boolean {
  return isAgentRulesOptedOut(targetDir);
}

/** Merges the managed AGENTS.md bootloader block cleanly into an existing AGENTS.md without clobbering user rules. */
export function mergeBootloaderContent(existingContent: string, templateContent: string): string {
  return mergeManagedBlock(existingContent, extractManagedBlock(templateContent));
}

export { BEGIN_MARKER, END_MARKER };
