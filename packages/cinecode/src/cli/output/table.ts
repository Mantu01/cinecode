import { createColors } from "picocolors";

type Colors = ReturnType<typeof createColors>;

const on = createColors(true);
const off = createColors(false);
let noColorOverride = false;

export function setTableNoColor(noColor: boolean): void {
  noColorOverride = noColor;
}

function isTableColorEnabled(): boolean {
  if (noColorOverride || process.env.NO_COLOR) return false;
  if (process.env.FORCE_COLOR && process.env.FORCE_COLOR !== "0") return true;
  return process.stderr?.isTTY === true;
}

export const pc: Colors = new Proxy({} as Colors, {
  get(_target, prop) {
    const source = (isTableColorEnabled() ? on : off) as unknown as Record<string | symbol, unknown>;
    const value = source[prop];
    return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(source) : value;
  },
});

export type StatusPill = "PASS" | "WARN" | "FAIL" | "SKIP" | "INFO" | "DONE";

export interface TableOptions {
  readonly headers?: readonly string[];
  readonly gap?: number;
  readonly separator?: boolean;
  readonly indent?: number;
}

const PILL_COLORS: Readonly<Record<StatusPill, string>> = {
  PASS: "32",
  WARN: "33",
  FAIL: "31",
  SKIP: "2",
  INFO: "36",
  DONE: "32",
};

/** Renders a semantic status pill, colour-gated. */
export function statusPill(status: StatusPill, options: { readonly color: boolean }): string {
  const text = `[${status}]`;
  if (!options.color) return text;
  return `\x1b[${PILL_COLORS[status] ?? "0"}m${text}\x1b[0m`;
}

/** Renders right-padded columns so headers and rows stay aligned on every terminal width. */
export function renderTable(
  rows: readonly (readonly string[])[],
  options: TableOptions = {},
): string {
  const gap = " ".repeat(Math.max(1, options.gap ?? 2));
  const indent = " ".repeat(Math.max(0, options.indent ?? 0));
  const headers = options.headers ?? [];
  const all = headers.length > 0 ? [headers, ...rows] : rows;
  if (all.length === 0) return "";
  const width = Math.max(...all.map((r) => r.length));
  const widths: number[] = [];
  for (let i = 0; i < width; i += 1) {
    widths.push(Math.max(0, ...all.map((r) => (r[i] ?? "").length)));
  }
  const line = (row: readonly string[]): string =>
    `${indent}${widths.map((w, i) => (row[i] ?? "").padEnd(w)).join(gap).trimEnd()}`;
  const output = all.map(line);
  if (options.separator === true) {
    const separator = `${indent}${widths.map((w) => "-".repeat(w)).join(gap)}`;
    const insertAt = headers.length > 0 ? 1 : 0;
    output.splice(insertAt, 0, separator);
  }
  return output.join("\n");
}

/** Renders a single bold-free section header line used above tables. */
export function sectionHeader(title: string, count?: number): string {
  return count === undefined ? title : `${title} (${count})`;
}
