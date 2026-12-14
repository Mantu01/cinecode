/** Byte and duration formatting helpers shared by CLI and pipeline output. */

const BYTE_UNITS = ["B", "KB", "MB", "GB"] as const;

export interface ByteFormatOptions {
  readonly zero?: string;
  readonly separator?: string;
  readonly byteDigits?: number;
  readonly gbDigits?: number;
}

/** Formats a byte count as `123.4 MB`, with caller-controlled zero text and spacing. */
export function formatBytes(bytes: number, options: ByteFormatOptions = {}): string {
  if (bytes <= 0) return options.zero ?? "0 B";
  const separator = options.separator ?? " ";
  let size = bytes;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < BYTE_UNITS.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  const digits = unitIndex === 0
    ? options.byteDigits ?? 0
    : unitIndex === BYTE_UNITS.length - 1
      ? options.gbDigits ?? 1
      : 1;
  return `${size.toFixed(digits)}${separator}${BYTE_UNITS[unitIndex]}`;
}

/** Formats seconds as `m:ss.mmm` or `h:mm:ss.mmm` for tabular media output. */
export function formatDuration(seconds: number, zeroText = "unknown"): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return zeroText;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.round((seconds % 1) * 1000);
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}.${ms.toString().padStart(3, "0")}`;
  }
  return `${m}:${s.toString().padStart(2, "0")}.${ms.toString().padStart(3, "0")}`;
}
