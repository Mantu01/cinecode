import type { CinecodeError } from "../errors/index.js";
import { recordDegradation } from "../errors/degradations.js";

export * from "./checkpoint.js";

export type RecoveryStrategy = "retry" | "skip" | "abort";

export interface RecoveryPolicy {
  /** Strategy to apply when this phase encounters an error. */
  readonly strategy: RecoveryStrategy;
  /** Maximum number of retry attempts before falling back. */
  readonly maxRetries: number;
  /** Time to wait between retries (milliseconds). */
  readonly retryDelayMs: number;
  readonly fallbackFrame?: (error: CinecodeError, frame: number) => Buffer | null;
  readonly onRecovery?: (error: CinecodeError, attempt: number) => void;
}

/** Default frame recovery: retry once, then skip with a warning. */
export const DEFAULT_FRAME_RECOVERY: RecoveryPolicy = {
  strategy: "retry",
  maxRetries: 1,
  retryDelayMs: 100,
  onRecovery: (error, attempt) => {
    recordDegradation({
      code: error.code ?? "CC4001",
      what: "frame render recovery",
      reason: `attempt ${attempt}: ${error.message}`,
      instead: "frame retried",
    });
  },
};

/** Audio recovery: always skip rather than abort. */
export const DEFAULT_AUDIO_RECOVERY: RecoveryPolicy = {
  strategy: "skip",
  maxRetries: 0,
  retryDelayMs: 0,
  onRecovery: (error) => {
    recordDegradation({
      code: error.code ?? "CC2004",
      what: "audio recovery",
      reason: error.message,
      instead: "audio track skipped",
    });
  },
};

/** Mux recovery: attempt re-encode once, then abort. */
export const DEFAULT_MUX_RECOVERY: RecoveryPolicy = {
  strategy: "retry",
  maxRetries: 1,
  retryDelayMs: 500,
  onRecovery: (error) => {
    recordDegradation({
      code: error.code ?? "CC4003",
      what: "mux recovery",
      reason: error.message,
      instead: "mux retried",
    });
  },
};

export type FailurePhase = "frame" | "audio" | "mux" | "chunk";

export interface RecoveryOutcome<T> {
  readonly status: "ok" | "recovered" | "failed";
  readonly value?: T;
  readonly error?: Error;
}

/** Wraps a function with recovery logic. Retries up to maxRetries times. */
export async function withRecovery<T>(
  fn: () => Promise<T>,
  strategy: RecoveryStrategy,
  maxRetries: number,
  retryDelayMs: number = 0,
  onRecovery?: (error: CinecodeError, attempt: number) => void,
): Promise<RecoveryOutcome<T>> {
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const result = await fn();
      return { status: "ok", value: result };
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (onRecovery && lastError instanceof Error) {
        onRecovery(lastError as CinecodeError, attempt);
      }
      if (attempt >= maxRetries) break;
      if (retryDelayMs > 0) {
        await new Promise(r => setTimeout(r, retryDelayMs));
      }
    }
  }

  if (strategy === "abort") {
    return { status: "failed", error: lastError! };
  }
  return { status: "recovered", error: lastError! };
}

export function resolveStrategy(policy: RecoveryPolicy | undefined, phase: FailurePhase): RecoveryStrategy {
  switch (phase) {
    case "frame": return policy?.strategy ?? DEFAULT_FRAME_RECOVERY.strategy;
    case "audio": return policy?.strategy ?? DEFAULT_AUDIO_RECOVERY.strategy;
    case "mux": return policy?.strategy ?? DEFAULT_MUX_RECOVERY.strategy;
    case "chunk": return policy?.strategy ?? DEFAULT_FRAME_RECOVERY.strategy;
  }
}

export const DEFAULT_RECOVERY = {
  maxRetries: 1,
  fallbackFrame: null as ((error: CinecodeError, frame: number) => Buffer | null) | null,
};

/** Creates an opaque black fallback frame buffer matching composition pixel dimensions. */
export function createFallbackFrameBuffer(composition: {
  readonly width: number;
  readonly height: number;
  readonly bitDepth?: 8 | 10;
}): Buffer {
  const width = Math.max(1, Math.floor(composition.width));
  const height = Math.max(1, Math.floor(composition.height));
  if (composition.bitDepth === 10) {
    const buffer = Buffer.alloc(width * height * 8);
    for (let offset = 6; offset < buffer.byteLength; offset += 8) {
      buffer.writeUInt16LE(65535, offset);
    }
    return buffer;
  }
  const buffer = Buffer.alloc(width * height * 4);
  for (let offset = 3; offset < buffer.byteLength; offset += 4) {
    buffer[offset] = 255;
  }
  return buffer;
}
