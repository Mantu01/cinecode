import type { PhonemeVisemeCue } from "./phoneme-g2p.js";

/** Clamps viseme boundaries so none last shorter than `minFrames / fps` (default 2f @ 24fps). */
export function enforceMinimumVisemeDwell(
  cues: readonly PhonemeVisemeCue[],
  fps = 24,
  minFrames = 2,
  coalesceDuplicates = true,
): readonly PhonemeVisemeCue[] {
  if (cues.length === 0) return [];
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 24;
  const minDur = Math.max(1 / safeFps, Math.max(1, minFrames) / safeFps);

  let working = cues.map((cue) => ({ ...cue }));
  if (coalesceDuplicates) {
    const merged: PhonemeVisemeCue[] = [];
    for (const cue of working) {
      const prev = merged[merged.length - 1];
      if (prev && prev.viseme === cue.viseme && Math.abs(prev.endSeconds - cue.startSeconds) < 1e-6) {
        merged[merged.length - 1] = {
          ...prev,
          text: prev.text === cue.text || cue.viseme === "rest" ? prev.text : `${prev.text}${cue.text}`,
          endSeconds: cue.endSeconds,
        };
      } else {
        merged.push(cue);
      }
    }
    working = merged;
  }

  const out: PhonemeVisemeCue[] = [];
  for (let i = 0; i < working.length; i++) {
    const current = working[i]!;
    const duration = current.endSeconds - current.startSeconds;
    if (duration + 1e-9 >= minDur || working.length === 1) {
      out.push(current);
      continue;
    }
    const prev = out[out.length - 1];
    const next = working[i + 1];
    if (current.viseme !== "rest" && next && next.viseme !== "rest" && current.endSeconds - current.startSeconds < minDur) {
      const needed = minDur - duration;
      const availableNext = next.endSeconds - next.startSeconds;
      if (availableNext - needed >= minDur) {
        working[i + 1] = { ...next, startSeconds: current.startSeconds + minDur };
        out.push({ ...current, endSeconds: current.startSeconds + minDur });
        continue;
      }
    }
    if (prev && (prev.openAmount >= current.openAmount || !next)) {
      out[out.length - 1] = { ...prev, endSeconds: current.endSeconds };
    } else if (next) {
      working[i + 1] = { ...next, startSeconds: current.startSeconds };
    } else {
      out.push(current);
    }
  }
  return out;
}
