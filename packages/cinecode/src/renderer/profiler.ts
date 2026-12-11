import { getBoundsMissCounts } from "./bounds/diagnostics.js";

export interface FrameClipProfile {
  readonly clipId: string;
  readonly name: string;
  readonly type: string;
  readonly trackIndex: number;
  readonly mode: "direct" | "layer" | "post";
  readonly ms: number;
  readonly effects?: readonly string[];
}

export interface FrameEffectProfile {
  readonly name: string;
  readonly clipId?: string;
  readonly ms: number;
}

export interface FrameRenderProfile {
  readonly totalMs: number;
  readonly clips: readonly FrameClipProfile[];
  readonly effects: readonly FrameEffectProfile[];
  readonly postProcessingMs: number;
  readonly reused: boolean;
  readonly boundsMisses: Readonly<Record<string, number>>;
}

export interface FrameProfilerCollector {
  recordClip(entry: FrameClipProfile): void;
  recordEffect(entry: FrameEffectProfile): void;
  recordPostProcessing(ms: number): void;
  finalize(totalMs: number, reused?: boolean): FrameRenderProfile;
}

/** Collects zero-overhead per-clip and per-effect timings for Studio preview frames. */
export function createFrameProfilerCollector(): FrameProfilerCollector {
  const clips: FrameClipProfile[] = [];
  const effects: FrameEffectProfile[] = [];
  let postProcessingMs = 0;

  return {
    recordClip(entry) {
      clips.push(entry);
    },
    recordEffect(entry) {
      effects.push(entry);
    },
    recordPostProcessing(ms) {
      postProcessingMs += ms;
    },
    finalize(totalMs, reused = false) {
      const round = (v: number): number => Math.round(v * 100) / 100;
      return {
        totalMs: round(totalMs),
        clips: clips
          .map((c) => ({ ...c, ms: round(c.ms) }))
          .sort((a, b) => b.ms - a.ms),
        effects: effects
          .map((e) => ({ ...e, ms: round(e.ms) }))
          .sort((a, b) => b.ms - a.ms),
        postProcessingMs: round(postProcessingMs),
        reused,
        boundsMisses: getBoundsMissCounts(),
      };
    },
  };
}
