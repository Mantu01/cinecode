export interface TimeQuantizeOptions {
  readonly timeStep?: number;
  readonly holdFrames?: number;
  readonly timeScale?: number;
  readonly loop?: boolean | "pingpong";
  readonly durationFrames?: number;
  readonly muted?: boolean;
}

/**
 * Deterministically quantizes a local frame for animation cadence ("on 2s/3s"), time scaling,
 * looping / pingpong wrapping, and mute skipping. Returns `null` when muted.
 */
export function quantizeFrame(
  localFrame: number,
  options: TimeQuantizeOptions = {},
): number | null {
  if (options.muted === true) return null;
  const scale =
    options.timeScale !== undefined && Number.isFinite(options.timeScale)
      ? Math.max(0, options.timeScale)
      : 1;
  const scaled = localFrame * scale;
  const rawStep = options.holdFrames ?? options.timeStep ?? 1;
  const step = Number.isFinite(rawStep) && rawStep >= 1 ? Math.floor(rawStep) : 1;
  let stepped = step > 1 ? Math.floor(scaled / step) * step : scaled;

  const dur = options.durationFrames;
  if (dur !== undefined && dur > 0) {
    const intDur = Math.max(1, Math.floor(dur));
    if (options.loop === true) {
      stepped = ((stepped % intDur) + intDur) % intDur;
    } else if (options.loop === "pingpong") {
      if (intDur <= 1) return 0;
      const period = intDur * 2 - 2;
      const mod = ((stepped % period) + period) % period;
      stepped = mod < intDur ? mod : period - mod;
    } else {
      stepped = Math.max(0, Math.min(intDur - 1, stepped));
    }
  }
  return Math.max(0, stepped);
}

/** Extracts `TimeQuantizeOptions` from a clip or track-like object. */
export function timeQuantizeOptionsOf(source: {
  readonly timeStep?: number;
  readonly holdFrames?: number;
  readonly timeScale?: number;
  readonly loop?: boolean | "pingpong";
  readonly muted?: boolean;
}): TimeQuantizeOptions {
  return {
    ...(source.timeStep !== undefined ? { timeStep: source.timeStep } : {}),
    ...(source.holdFrames !== undefined ? { holdFrames: source.holdFrames } : {}),
    ...(source.timeScale !== undefined ? { timeScale: source.timeScale } : {}),
    ...(source.loop !== undefined ? { loop: source.loop } : {}),
    ...(source.muted !== undefined ? { muted: source.muted } : {}),
  };
}
