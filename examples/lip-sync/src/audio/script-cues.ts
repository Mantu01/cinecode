export interface SpeechCue {
  readonly start: number;
  readonly end: number;
  readonly caption: string;
  readonly phonetic: string;
  readonly attitude: "warn" | "explain" | "curious" | "logic" | "solve" | "conclude";
  readonly gesture: "pointUp" | "openTwo" | "pointBoard" | "count1" | "count2" | "count3" | "approve" | "chop" | "idle";
  readonly boardId: string;
}

export const SPEECH_CUES: readonly SpeechCue[] = [
  { start: 0.17, end: 1.38, caption: "Agar tum SQL mein", phonetic: "agar tum ess queue ell mein", attitude: "warn", gesture: "pointBoard", boardId: "trap-editor" },
  { start: 1.38, end: 2.40, caption: "NULL equals to NULL", phonetic: "null equals to null", attitude: "warn", gesture: "pointUp", boardId: "trap-editor" },
  { start: 2.40, end: 3.16, caption: "likh rahe ho, toh", phonetic: "likh rahe ho, toh", attitude: "warn", gesture: "openTwo", boardId: "trap-editor" },
  { start: 3.26, end: 4.60, caption: "tum SQL ke sabse", phonetic: "tum ess queue ell ke sabse", attitude: "warn", gesture: "pointUp", boardId: "trap-warning" },
  { start: 4.60, end: 6.02, caption: "common trap mein se ek", phonetic: "common trap mein se ek", attitude: "warn", gesture: "pointUp", boardId: "trap-warning" },
  { start: 6.02, end: 7.04, caption: "mein phas rahe ho,", phonetic: "mein phuss rahe ho,", attitude: "warn", gesture: "openTwo", boardId: "trap-warning" },
  { start: 7.13, end: 8.52, caption: "aur iska reason samajhna", phonetic: "aur iska reason samajhna", attitude: "explain", gesture: "openTwo", boardId: "trap-warning" },
  { start: 8.52, end: 9.88, caption: "har SQL developer ke", phonetic: "har ess queue ell developer ke", attitude: "explain", gesture: "pointBoard", boardId: "trap-warning" },
  { start: 9.88, end: 11.18, caption: "liye zaroori hai.", phonetic: "liye zaroori hai.", attitude: "explain", gesture: "chop", boardId: "trap-warning" },

  { start: 11.28, end: 12.22, caption: "Dekho, SQL mein NULL", phonetic: "dekho, ess queue ell mein null", attitude: "explain", gesture: "pointBoard", boardId: "zero-vs-null" },
  { start: 12.22, end: 13.48, caption: "ka matlab zero nahi", phonetic: "ka matlab zero nahin", attitude: "explain", gesture: "count1", boardId: "zero-vs-null" },
  { start: 13.58, end: 14.82, caption: "hota, empty string nahi", phonetic: "hota, empty string nahin", attitude: "explain", gesture: "count2", boardId: "zero-vs-null" },
  { start: 14.95, end: 15.80, caption: "hota, aur na hi koi", phonetic: "hota, aur na hee koi", attitude: "explain", gesture: "openTwo", boardId: "zero-vs-null" },
  { start: 15.80, end: 16.86, caption: "normal value hoti hai.", phonetic: "normal value hoti hai.", attitude: "explain", gesture: "chop", boardId: "zero-vs-null" },

  { start: 16.95, end: 17.88, caption: "NULL ka matlab hai", phonetic: "null ka matlab hai", attitude: "curious", gesture: "pointBoard", boardId: "unknown-meaning" },
  { start: 17.96, end: 20.24, caption: "unknown, yaani value missing", phonetic: "unknown, yaani value missing", attitude: "curious", gesture: "openTwo", boardId: "unknown-meaning" },
  { start: 20.38, end: 21.42, caption: "hai ya pata nahi hai.", phonetic: "hai ya pata nahin hai.", attitude: "curious", gesture: "openTwo", boardId: "unknown-meaning" },

  { start: 21.49, end: 22.78, caption: "Sabse interesting part dekho,", phonetic: "sabse interesting part dekho,", attitude: "curious", gesture: "pointUp", boardId: "comparison-unknown" },
  { start: 22.86, end: 23.98, caption: "jab tum likhte ho", phonetic: "jab tum likhte ho", attitude: "explain", gesture: "pointBoard", boardId: "comparison-unknown" },
  { start: 24.14, end: 25.55, caption: "SELECT NULL = NULL,", phonetic: "select null equals to", attitude: "explain", gesture: "pointBoard", boardId: "comparison-unknown" },
  { start: 25.55, end: 26.74, caption: "toh iska result", phonetic: "null, toh iska result", attitude: "curious", gesture: "openTwo", boardId: "comparison-unknown" },
  { start: 26.82, end: 28.22, caption: "TRUE nahi, balki UNKNOWN", phonetic: "true nahin, balki unknown", attitude: "warn", gesture: "chop", boardId: "unknown-result" },
  { start: 28.22, end: 28.86, caption: "hota hai.", phonetic: "hota hai.", attitude: "warn", gesture: "openTwo", boardId: "unknown-result" },

  { start: 28.93, end: 30.24, caption: "Kyunki SQL ko nahi", phonetic: "kyunki ess queue ell ko nahin", attitude: "explain", gesture: "openTwo", boardId: "unknown-result" },
  { start: 30.24, end: 31.38, caption: "pata ki dono NULL", phonetic: "pata ki dono null", attitude: "explain", gesture: "count2", boardId: "comparison-unknown" },
  { start: 31.38, end: 32.82, caption: "ki actual value same", phonetic: "ki actual value same", attitude: "curious", gesture: "openTwo", boardId: "comparison-unknown" },
  { start: 32.82, end: 33.90, caption: "hai ya different, aur", phonetic: "hai ya different, aur", attitude: "curious", gesture: "openTwo", boardId: "comparison-unknown" },

  { start: 33.96, end: 35.12, caption: "isi wajah se agar", phonetic: "isi wajah se agar", attitude: "warn", gesture: "pointBoard", boardId: "where-zero-rows" },
  { start: 35.12, end: 36.18, caption: "tum WHERE clause mein", phonetic: "tum where clause mein", attitude: "warn", gesture: "pointBoard", boardId: "where-zero-rows" },
  { start: 36.18, end: 37.24, caption: "NULL = NULL", phonetic: "null equals to null", attitude: "warn", gesture: "pointUp", boardId: "where-zero-rows" },
  { start: 37.24, end: 38.50, caption: "use karoge, toh koi", phonetic: "use karoge, toh koi", attitude: "warn", gesture: "openTwo", boardId: "where-zero-rows" },
  { start: 38.50, end: 39.80, caption: "row match nahi hogi.", phonetic: "row match nahin hogi.", attitude: "warn", gesture: "chop", boardId: "where-zero-rows" },

  { start: 39.86, end: 41.28, caption: "SQL mein comparison sirf", phonetic: "ess queue ell mein comparison sirf", attitude: "logic", gesture: "pointBoard", boardId: "three-valued-logic" },
  { start: 41.38, end: 42.60, caption: "TRUE aur FALSE par", phonetic: "true aur false par", attitude: "logic", gesture: "count2", boardId: "three-valued-logic" },
  { start: 42.60, end: 43.86, caption: "nahi, balki three-valued", phonetic: "nahin, balki three valued", attitude: "logic", gesture: "count3", boardId: "three-valued-logic" },
  { start: 43.86, end: 45.64, caption: "logic par kaam karta hai.", phonetic: "logic par kaam karta hai.", attitude: "logic", gesture: "openTwo", boardId: "three-valued-logic" },
  { start: 45.72, end: 46.20, caption: "TRUE,", phonetic: "true,", attitude: "logic", gesture: "count1", boardId: "three-valued-logic" },
  { start: 46.20, end: 46.72, caption: "FALSE", phonetic: "false", attitude: "logic", gesture: "count2", boardId: "three-valued-logic" },
  { start: 46.72, end: 47.34, caption: "aur UNKNOWN.", phonetic: "aur unknown.", attitude: "logic", gesture: "count3", boardId: "three-valued-logic" },

  { start: 47.48, end: 48.32, caption: "Toh phir NULL ko", phonetic: "toh phir null ko", attitude: "curious", gesture: "pointUp", boardId: "is-null-fix" },
  { start: 48.32, end: 49.35, caption: "check kaise karenge?", phonetic: "check kaise karenge?", attitude: "curious", gesture: "openTwo", boardId: "is-null-fix" },

  { start: 49.48, end: 50.94, caption: "Simple, IS NULL ka", phonetic: "simple, is null ka", attitude: "solve", gesture: "approve", boardId: "is-null-fix" },
  { start: 50.94, end: 51.90, caption: "use karke.", phonetic: "use karke.", attitude: "solve", gesture: "pointBoard", boardId: "is-null-fix" },
  { start: 52.00, end: 54.06, caption: "Example, SELECT NULL IS NULL,", phonetic: "example, select null is", attitude: "solve", gesture: "pointBoard", boardId: "is-null-fix" },
  { start: 54.06, end: 55.94, caption: "iska result TRUE hoga.", phonetic: "null, iska result true hoga.", attitude: "solve", gesture: "approve", boardId: "is-null-fix" },

  { start: 56.08, end: 57.16, caption: "Aur agar tumhe check", phonetic: "aur agar tumhe check", attitude: "solve", gesture: "openTwo", boardId: "is-not-null-fix" },
  { start: 57.16, end: 58.24, caption: "karna hai ki kisi", phonetic: "karna hai ki kisi", attitude: "explain", gesture: "pointBoard", boardId: "is-not-null-fix" },
  { start: 58.24, end: 59.46, caption: "column mein NULL value", phonetic: "column mein null value", attitude: "explain", gesture: "pointBoard", boardId: "is-not-null-fix" },
  { start: 59.46, end: 60.52, caption: "nahi hai, toh use", phonetic: "nahin hai, toh use", attitude: "solve", gesture: "pointUp", boardId: "is-not-null-fix" },
  { start: 60.52, end: 61.96, caption: "karo, WHERE clause ke", phonetic: "karo, where clause ke", attitude: "solve", gesture: "pointBoard", boardId: "db-filter-success" },
  { start: 61.96, end: 63.92, caption: "saath column IS NOT NULL.", phonetic: "saath column is not null.", attitude: "solve", gesture: "approve", boardId: "db-filter-success" },

  { start: 64.08, end: 65.10, caption: "Bas ek rule yaad", phonetic: "bas ek rule yaad", attitude: "conclude", gesture: "pointUp", boardId: "final-rule" },
  { start: 65.10, end: 66.58, caption: "rakhna, NULL ko compare", phonetic: "rakhna, null ko compare", attitude: "conclude", gesture: "pointBoard", boardId: "final-rule" },
  { start: 66.58, end: 68.34, caption: "karo IS se, equals", phonetic: "karo is se, equals", attitude: "conclude", gesture: "approve", boardId: "final-rule" },
  { start: 68.34, end: 68.96, caption: "to se nahi.", phonetic: "to se nahin.", attitude: "conclude", gesture: "chop", boardId: "final-rule" },

  { start: 69.54, end: 70.72, caption: "Ye chhoti si mistake", phonetic: "ye chhoti see mistake", attitude: "warn", gesture: "pointUp", boardId: "final-rule" },
  { start: 70.72, end: 72.06, caption: "tumhari SQL queries ke", phonetic: "tumhari ess queue ell queries ke", attitude: "conclude", gesture: "openTwo", boardId: "final-rule" },
  { start: 72.06, end: 73.60, caption: "results completely change", phonetic: "results completely change", attitude: "conclude", gesture: "approve", boardId: "final-rule" },
  { start: 73.60, end: 74.08, caption: "kar sakti hai.", phonetic: "kar sakti hai.", attitude: "conclude", gesture: "idle", boardId: "final-rule" },
];

export function activeCueAt(time: number): SpeechCue | null {
  for (let i = 0; i < SPEECH_CUES.length; i += 1) {
    const cue = SPEECH_CUES[i]!;
    if (time >= cue.start && time < cue.end) return cue;
  }
  return null;
}

export function activeBoardAt(time: number): string {
  let latest = "trap-editor";
  for (let i = 0; i < SPEECH_CUES.length; i += 1) {
    const cue = SPEECH_CUES[i]!;
    if (time >= cue.start) latest = cue.boardId;
  }
  return latest;
}

export function activeMoodAt(time: number): {
  readonly attitude: SpeechCue["attitude"];
  readonly gesture: SpeechCue["gesture"];
  readonly progress: number;
} {
  for (let i = 0; i < SPEECH_CUES.length; i += 1) {
    const cue = SPEECH_CUES[i]!;
    if (time >= cue.start && time < cue.end) {
      const span = Math.max(0.05, cue.end - cue.start);
      return {
        attitude: cue.attitude,
        gesture: cue.gesture,
        progress: Math.max(0, Math.min(1, (time - cue.start) / span)),
      };
    }
  }
  const last = SPEECH_CUES[SPEECH_CUES.length - 1]!;
  if (time >= last.end) {
    return { attitude: "conclude", gesture: "idle", progress: 1 };
  }
  return { attitude: "warn", gesture: "idle", progress: 0 };
}
