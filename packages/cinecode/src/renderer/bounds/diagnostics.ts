const misses = new Map<string, number>();

/** Records one unknown-bounds result for a clip type. */
export function recordBoundsMiss(type: string): void {
  misses.set(type, (misses.get(type) ?? 0) + 1);
}

export function getBoundsMissCounts(): Readonly<Record<string, number>> {
  return Object.fromEntries([...misses.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

export function resetBoundsMissCounts(): void {
  misses.clear();
}
