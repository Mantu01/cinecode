export type RenderStage = "preparing" | "rendering" | "mixing-audio" | "encoding" | "multiplexing" | "done";

export interface ProgressEvent {
  readonly type: "start" | "frame" | "chunk" | "progress" | "audio-start" | "audio-done" | "encoding" | "muxing" | "done" | "error" | "warning";
  readonly stage: RenderStage;
  readonly percent: number;
  readonly percentage?: number;
  readonly completed?: number;
  readonly total?: number;
  readonly frame?: number;
  readonly totalFrames?: number;
  readonly fps?: number;
  readonly instantaneousFps?: number;
  readonly elapsed?: number;
  readonly remaining?: number;
  readonly elapsedMs?: number;
  readonly remainingMs?: number;
  readonly cacheHits?: number;
  readonly cacheHitRatio?: number;
  readonly memoryBytes?: number;
  readonly message?: string;
}

export type ProgressHandler = (event: ProgressEvent) => void;

export interface ProgressReporterOptions {
  readonly totalFrames: number;
  readonly onProgress?: ProgressHandler;
  readonly silent?: boolean;
  readonly onWarning?: (message: string, stage: RenderStage) => void;
  readonly emaAlpha?: number;
  readonly windowSize?: number;
  readonly refreshIntervalMs?: number;
  readonly terminal?: boolean;
  readonly phaseWeights?: Partial<Record<RenderStage, number>>;
}

export interface EmaState {
  value: number | null;
  samples: number;
}

export const DEFAULT_EMA_ALPHA = 0.15;
export const DEFAULT_WINDOW_SIZE = 50;
export const DEFAULT_REFRESH_INTERVAL_MS = 500;

export const DEFAULT_PHASE_WEIGHTS: Readonly<Record<RenderStage, number>> = {
  preparing: 0.01,
  rendering: 0.82,
  "mixing-audio": 0.08,
  encoding: 0.06,
  multiplexing: 0.03,
  done: 1,
};

export function createEma(_alpha: number): EmaState {
  return { value: null, samples: 0 };
}

export function updateEma(state: EmaState, sample: number, alpha: number): number {
  if (Number.isFinite(sample) && sample >= 0) {
    state.value = state.value === null ? sample : state.value + alpha * (sample - state.value);
    state.samples += 1;
  }
  return state.value ?? sample;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle]!;
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

export function formatTime(ms: number): string {
  const safe = Number.isFinite(ms) && ms > 0 ? ms : 0;
  const totalSeconds = Math.floor(safe / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
  return `${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
}
