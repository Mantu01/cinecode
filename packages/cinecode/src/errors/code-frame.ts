import { readFileSync } from "node:fs";
import { createColors } from "picocolors";
import { stripAnsiSequences } from "../shared/ansi-ui.js";
import type { ErrorLocation } from "./codes.js";

export interface CodeFrameOptions {
  readonly contextLines?: number;
  readonly color?: boolean;
}

export { stripAnsiSequences as stripAnsi };

function visualColumnOffset(rawLine: string, column: number | undefined): number {
  if (column === undefined || !Number.isInteger(column) || column < 1) {
    const firstNonSpace = rawLine.search(/\S/);
    if (firstNonSpace <= 0) return 0;
    return rawLine.slice(0, firstNonSpace).replace(/\t/g, "  ").length;
  }
  const bounded = Math.min(column - 1, rawLine.length);
  return rawLine.slice(0, bounded).replace(/\t/g, "  ").length;
}

/** Extracts a read-only +/-2 line code frame with line numbers and caret pointer. */
export function extractCodeFrame(
  filePath: string | undefined,
  line: number | undefined,
  column?: number,
  options: CodeFrameOptions = {},
): string | undefined {
  if (!filePath || line === undefined || !Number.isInteger(line) || line < 1) return undefined;

  let source: string;
  try {
    source = readFileSync(filePath, "utf8");
  } catch { // Note: handled: unreadable or virtual paths omit code frames
    return undefined;
  }

  const lines = source.split(/\r?\n/);
  if (line > lines.length) return undefined;

  const context = Math.max(0, options.contextLines ?? 2);
  const start = Math.max(1, line - context);
  const end = Math.min(lines.length, line + context);
  const gutterWidth = String(end).length;

  const pc = createColors(options.color === true);

  const rendered: string[] = [];
  for (let current = start; current <= end; current += 1) {
    const rawLine = lines[current - 1] ?? "";
    const displayLine = rawLine.replace(/\t/g, "  ");
    const lineNo = String(current).padStart(gutterWidth, " ");
    const marker = current === line ? `${pc.red(">")} ` : "  ";
    const text = current === line ? pc.bold(displayLine) : displayLine;
    rendered.push(`${marker}${pc.gray(`${lineNo} |`)} ${text}`);

    if (current === line) {
      const offset = visualColumnOffset(rawLine, column);
      const pad = " ".repeat(gutterWidth);
      const caretPad = " ".repeat(offset);
      rendered.push(`  ${pc.gray(`${pad} |`)} ${caretPad}${pc.red("^~~~")}`);
    }
  }

  return rendered.join("\n");
}

export function extractCodeFrameForLocation(
  location: ErrorLocation | undefined,
  color = false,
): string | undefined {
  if (!location?.file || location.line === undefined) return undefined;
  return extractCodeFrame(location.file, location.line, location.column, { color });
}
