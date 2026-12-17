export interface ByteFormatOptions {
  readonly zero?: string;
  readonly separator?: string;
  readonly byteDigits?: number;
  readonly gbDigits?: number;
}

const BYTE_UNITS = ["B", "KB", "MB", "GB"] as const;

export function formatBytes(bytes: number, options: ByteFormatOptions = {}): string {
  if (bytes <= 0) return options.zero ?? "0 B";
  const separator = options.separator ?? " ";
  let size = bytes;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < BYTE_UNITS.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  const digits =
    unitIndex === 0
      ? options.byteDigits ?? 0
      : unitIndex === BYTE_UNITS.length - 1
        ? options.gbDigits ?? 1
        : 1;
  return `${size.toFixed(digits)}${separator}${BYTE_UNITS[unitIndex]}`;
}

export function formatDuration(seconds: number, zeroText = "unknown"): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return zeroText;
  const totalMs = Math.round(seconds * 1000);
  if (totalMs <= 0) return zeroText;
  const ms = totalMs % 1000;
  const totalSeconds = Math.floor(totalMs / 1000);
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}

export function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function escapeHtml(value: string): string {
  return escapeXml(value).replaceAll("'", "&#39;");
}
