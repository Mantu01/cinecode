import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createColors } from "picocolors";
import type { CinecodeError } from "./codes.js";
import { extractCodeFrame, stripAnsi } from "./code-frame.js";
import { cleanStackTrace } from "./user-module.js";

const DOCS_MESSAGES_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "docs", "messages");

function resolveErrorDocPath(code: string): string {
  const lower = code.toLowerCase();
  return existsSync(join(DOCS_MESSAGES_DIR, `${lower}.md`)) ? `messages/${lower}.md` : `messages/index.md#${lower}`;
}

export function formatError(error: CinecodeError, verbose = false, color = true): string {
  const parts: string[] = [];
  const pc = createColors(color);

  const kind = error.severity === "error" ? pc.red("error") : pc.yellow("warning");
  const cleanMessage = error.message.replace(new RegExp(`^\\[?${error.code}\\]?\\s*`), "");
  parts.push(`${kind}${pc.bold(`[${error.code}]`)}: ${cleanMessage}`);

  if (error.location) {
    const locParts: string[] = [];
    if (error.location.file) locParts.push(error.location.file);
    if (error.location.line !== undefined) locParts.push(String(error.location.line));
    if (error.location.column !== undefined) locParts.push(String(error.location.column));
    if (error.location.clip) locParts.push(`clip ${error.location.clip}`);
    if (error.location.track) locParts.push(`track ${error.location.track}`);
    if (error.location.time) locParts.push(error.location.time);
    if (locParts.length > 0) {
      parts.push(`  ${pc.gray("at:")} ${locParts.join(":")}`);
    }
  } else if (verbose) {
    parts.push(`  ${pc.gray("at:")} runtime`);
  }

  const liveFrame =
    error.location?.file && error.location.line !== undefined
      ? extractCodeFrame(error.location.file, error.location.line, error.location.column, { color })
      : undefined;
  const renderedFrame = liveFrame ?? (error.codeFrame ? (color ? error.codeFrame : stripAnsi(error.codeFrame)) : undefined);
  if (renderedFrame) {
    for (const line of renderedFrame.split("\n")) {
      parts.push(`  ${line}`);
    }
  }

  if (error.fixHint) {
    parts.push(`  ${pc.yellow("hint:")} ${error.fixHint}`);
  }
  parts.push(`  ${pc.gray("docs:")} ${resolveErrorDocPath(error.code)}`);

  if (verbose && error.cause) {
    let current: unknown = error.cause;
    let depth = 1;
    while (current && depth <= 5) {
      const msg = current instanceof Error ? current.message : String(current);
      if (msg !== error.message) {
        parts.push(`  ${pc.gray(`Cause${depth > 1 ? ` (${depth})` : ""}`)}: ${msg}`);
      }
      current = current instanceof Error ? current.cause : undefined;
      depth += 1;
    }
  }

  if (verbose) {
    const causeStack = error.cause instanceof Error ? cleanStackTrace(error.cause.stack) : undefined;
    const rawStack = causeStack ?? cleanStackTrace(error.stack);
    if (rawStack) {
      parts.push(`\n${rawStack}`);
    }
  }

  return parts.join("\n");
}

/** Categorizes an error by its code prefix into a phase name. */
export function categorizeError(code: string): string {
  if (/^CC600[4-8]$/.test(code) || /^CC6[1-3]/.test(code)) return "effects";
  const prefix = code.slice(0, 3);
  const map: Record<string, string> = {
    CC1: "config",
    CC2: "media",
    CC3: "authoring",
    CC4: "render",
    CC5: "audio",
    CC6: "network",
    CC7: "environment",
    CC8: "plugin",
    CC9: "internal",
  };
  return map[prefix] ?? "general";
}
