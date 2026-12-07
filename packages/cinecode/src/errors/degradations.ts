import type { ErrorCode } from "./codes.js";

export interface Degradation {
  readonly code: string;
  readonly what: string;
  readonly field?: string;
  readonly requested?: unknown;
  readonly actual?: unknown;
  readonly reason: string;
  readonly input?: string;
  readonly instead: string;
}

export interface WarningRecord {
  readonly code: string;
  readonly message: string;
  readonly input?: string;
}

const degradations: Degradation[] = [];
const warnings: WarningRecord[] = [];
const notes: string[] = [];

/**
 * Records a non-fatal runtime fallback/degradation on the current invocation.
 *
 * @example
 * ```ts
 * import { recordDegradation } from "cinecode/errors";
 * recordDegradation({ code: "CC6101", what: "gpu", reason: "unavailable", instead: "software" });
 * ```
 */
export function recordDegradation(degradation: Degradation): void {
  const seen = degradations.some(
    (entry) =>
      entry.code === degradation.code &&
      entry.what === degradation.what &&
      entry.reason === degradation.reason &&
      entry.input === degradation.input,
  );
  if (!seen) degradations.push(degradation);
}

/**
 * Records a deduplicated warning message for the active invocation.
 *
 * @example
 * ```ts
 * import { recordWarning } from "cinecode/errors";
 * recordWarning({ code: "CC1014", message: "deprecated field" });
 * ```
 */
export function recordWarning(warning: WarningRecord): void {
  const seen = warnings.some(
    (entry) => entry.code === warning.code && entry.message === warning.message && entry.input === warning.input,
  );
  if (!seen) warnings.push(warning);
}

/**
 * Returns a snapshot of buffered degradations without clearing them.
 *
 * @example
 * ```ts
 * import { pendingDegradations } from "cinecode/errors";
 * const count = pendingDegradations().length;
 * ```
 */
export function pendingDegradations(): readonly Degradation[] {
  return [...degradations];
}

/**
 * Returns a snapshot of buffered warnings without clearing them.
 *
 * @example
 * ```ts
 * import { pendingWarnings } from "cinecode/errors";
 * const list = pendingWarnings();
 * ```
 */
export function pendingWarnings(): readonly WarningRecord[] {
  return [...warnings];
}

/**
 * Informational observations; never failures and never degradations.
 *
 * @example
 * ```ts
 * import { recordNote } from "cinecode/errors";
 * recordNote("encoder auto-selected software mode");
 * ```
 */
export function recordNote(message: string): void {
  if (!notes.includes(message)) notes.push(message);
}

/**
 * Returns a snapshot of buffered informational notes.
 *
 * @example
 * ```ts
 * import { pendingNotes } from "cinecode/errors";
 * const notes = pendingNotes();
 * ```
 */
export function pendingNotes(): readonly string[] {
  return [...notes];
}

/**
 * Drains and returns all buffered degradations for reporting.
 *
 * @example
 * ```ts
 * import { takeDegradations } from "cinecode/errors";
 * const items = takeDegradations();
 * ```
 */
export function takeDegradations(): Degradation[] {
  return degradations.splice(0, degradations.length);
}

/**
 * Drains and returns all buffered warnings for reporting.
 *
 * @example
 * ```ts
 * import { takeWarnings } from "cinecode/errors";
 * const items = takeWarnings();
 * ```
 */
export function takeWarnings(): WarningRecord[] {
  return warnings.splice(0, warnings.length);
}

/**
 * Clears all buffered degradations, warnings, and notes between jobs.
 *
 * @example
 * ```ts
 * import { resetDiagnostics } from "cinecode/errors";
 * resetDiagnostics();
 * ```
 */
export function resetDiagnostics(): void {
  degradations.length = 0;
  warnings.length = 0;
  notes.length = 0;
}

/**
 * Extracts a `CCxxxx` code prefix from an error or warning message.
 *
 * @example
 * ```ts
 * import { degradationCode } from "cinecode/errors";
 * const code = degradationCode("[CC6101] GPU fallback");
 * ```
 */
export function degradationCode(message: string): string {
  return message.match(/\[?(CC\d{4})\]?/)?.[1] ?? "CC9001";
}

/**
 * Runs `fallback` and records why the primary path was bypassed.
 *
 * @example
 * ```ts
 * import { degrade } from "cinecode/errors";
 * const value = degrade({ code: "CC6101", what: "effect", reason: "unsupported", instead: "skip" }, null);
 * ```
 */
export function degrade<T>(
  record: Omit<Degradation, "code"> & { readonly code: string | ErrorCode },
  fallback: T,
): T {
  recordDegradation({ ...record, code: String(record.code) });
  return fallback;
}

const emittedDeprecations = new Set<string>();

/**
 * Emits a coded deprecation warning (`CC1014`) at most once per process for a symbol.
 *
 * @example
 * ```ts
 * import { deprecate } from "cinecode";
 * deprecate("oldHelper", "compose", "1.1.0");
 * ```
 */
export function deprecate(symbol: string, replacement: string, since?: string): void {
  const key = `${symbol}->${replacement}`;
  if (emittedDeprecations.has(key)) return;
  emittedDeprecations.add(key);
  const sinceNote = since ? ` (deprecated since ${since})` : "";
  const message = `[CC1014] '${symbol}' is deprecated${sinceNote}; use '${replacement}' instead.`;
  recordWarning({ code: "CC1014", message, input: symbol });
  process.stderr.write(`${message}\n`);
}
