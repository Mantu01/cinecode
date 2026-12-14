import type { Point } from "./shapes/index.js";

/** Link configuration for a spring/Verlet secondary-motion pendulum chain (hair, cape, ribbon, tail). */
export interface SpringChainLink {
  readonly length: number;
  readonly mass?: number;
  readonly damping?: number;
  readonly stiffness?: number;
}

export interface SpringChainOptions {
  readonly linkLength?: number;
  readonly mass?: number;
  readonly damping?: number;
  readonly stiffness?: number;
}

export interface PendulumChainParams {
  /** Root anchor trajectory as a function of time `t` (seconds). */
  readonly anchorAtTime: (time: number) => Point;
  /** Target evaluation time in seconds. */
  readonly time: number;
  /** Spring links (excluding the root joint at index 0). */
  readonly links: readonly SpringChainLink[];
  /** Simulation step rate in Hz (default 60). */
  readonly simFps?: number;
  /** Lookback settle window in seconds so any random frame seek is bit-deterministic (default 1.0). */
  readonly windowSec?: number;
  /** Vertical gravity acceleration in px/s^2 (default 980). */
  readonly gravity?: number;
  /** Global damping per step in `[0, 1]` (default 0.92). */
  readonly damping?: number;
  /** Optional time-varying wind force `(t) => Point`. */
  readonly wind?: (time: number) => Point;
}

/** Creates a uniform spring chain specification of `count` links. */
export function createSpringChain(count: number, options: SpringChainOptions = {}): SpringChainLink[] {
  const safeCount = Math.max(1, Math.floor(count));
  const length = Math.max(1, options.linkLength ?? 24);
  return Array.from({ length: safeCount }, () => ({
    length,
    ...(options.mass !== undefined ? { mass: options.mass } : {}),
    ...(options.damping !== undefined ? { damping: options.damping } : {}),
    ...(options.stiffness !== undefined ? { stiffness: options.stiffness } : {}),
  }));
}

/**
 * Evaluates a deterministic Verlet constraint-solved pendulum chain at arbitrary `time`
 * by integrating over a fixed lookback window from `anchorAtTime`, guaranteeing exact parity
 * regardless of frame seek or worker execution order.
 */
export function evaluatePendulumChain(params: PendulumChainParams): readonly Point[] {
  const { links, anchorAtTime, time } = params;
  const startRoot = anchorAtTime(Math.max(0, time - (params.windowSec ?? 1.0)));
  if (links.length === 0) return [anchorAtTime(time)];

  const simFps = Math.max(15, params.simFps ?? 60);
  const dt = 1 / simFps;
  const windowSec = Math.max(dt, params.windowSec ?? 1.0);
  const gravity = params.gravity ?? 980;
  const globalDamping = Math.max(0.05, Math.min(0.999, params.damping ?? 0.92));

  const count = links.length + 1;
  const posX = new Float64Array(count);
  const posY = new Float64Array(count);
  const prevX = new Float64Array(count);
  const prevY = new Float64Array(count);

  posX[0] = prevX[0] = startRoot.x;
  posY[0] = prevY[0] = startRoot.y;
  let accumY = startRoot.y;
  for (let i = 0; i < links.length; i += 1) {
    accumY += Math.max(1e-3, links[i]!.length);
    posX[i + 1] = prevX[i + 1] = startRoot.x;
    posY[i + 1] = prevY[i + 1] = accumY;
  }

  const startT = Math.max(0, time - windowSec);
  const steps = Math.max(1, Math.round((time - startT) / dt));
  const dtSq = dt * dt;

  for (let step = 1; step <= steps; step += 1) {
    const simT = startT + step * dt;
    const anchor = anchorAtTime(simT);
    const windForce = params.wind ? params.wind(simT) : { x: 0, y: 0 };

    posX[0] = anchor.x;
    posY[0] = anchor.y;
    for (let i = 1; i < count; i += 1) {
      const link = links[i - 1]!;
      const drag = link.damping ?? globalDamping;
      const vx = (posX[i]! - prevX[i]!) * drag;
      const vy = (posY[i]! - prevY[i]!) * drag;
      prevX[i] = posX[i]!;
      prevY[i] = posY[i]!;
      const invMass = 1 / Math.max(0.1, link.mass ?? 1);
      posX[i] = posX[i]! + vx + windForce.x * invMass * dtSq;
      posY[i] = posY[i]! + vy + (gravity + windForce.y * invMass) * dtSq;
    }

    for (let relax = 0; relax < 4; relax += 1) {
      posX[0] = anchor.x;
      posY[0] = anchor.y;
      for (let i = 0; i < links.length; i += 1) {
        const restLen = Math.max(1e-3, links[i]!.length);
        const ax = posX[i]!;
        const ay = posY[i]!;
        const bx = posX[i + 1]!;
        const by = posY[i + 1]!;
        const dx = bx - ax;
        const dy = by - ay;
        const dist = Math.hypot(dx, dy) || 1e-6;
        const diff = (dist - restLen) / dist;
        const stiff = Math.max(0.1, Math.min(1, links[i]!.stiffness ?? 1));
        if (i === 0) {
          posX[i + 1] = bx - dx * diff * stiff;
          posY[i + 1] = by - dy * diff * stiff;
        } else {
          posX[i] = ax + dx * 0.5 * diff * stiff;
          posY[i] = ay + dy * 0.5 * diff * stiff;
          posX[i + 1] = bx - dx * 0.5 * diff * stiff;
          posY[i + 1] = by - dy * 0.5 * diff * stiff;
        }
      }
    }
  }

  return Array.from({ length: count }, (_, i) => ({ x: posX[i]!, y: posY[i]! }));
}

/** Volume-preserving anime squash & stretch scale from vertical speed or impact intensity. */
export function squashStretch(
  velocityOrAmount: number,
  options: { readonly intensity?: number; readonly maxStretch?: number } = {},
): { readonly scaleX: number; readonly scaleY: number } {
  const intensity = options.intensity ?? 0.002;
  const maxStretch = Math.max(1, options.maxStretch ?? 1.45);
  const rawY = 1 + Math.abs(velocityOrAmount) * intensity;
  const clampedY = velocityOrAmount >= 0
    ? Math.min(maxStretch, Math.max(1 / maxStretch, rawY))
    : Math.max(1 / maxStretch, 1 / Math.min(maxStretch, rawY));
  return {
    scaleX: Number((1 / clampedY).toFixed(4)),
    scaleY: Number(clampedY.toFixed(4)),
  };
}

/** Samples a deterministic math motion function across `[from, to]` into keyframe tuples `[timeSec, value]`. */
export function sampleMotionDriver<T>(
  fn: (time: number, progress: number) => T,
  options: { readonly from?: number; readonly to: number; readonly fps?: number; readonly samplesPerSec?: number },
): ReadonlyArray<readonly [number, T]> {
  const from = options.from ?? 0;
  const to = Math.max(from, options.to);
  const dur = to - from;
  if (dur <= 0) return [[from, fn(from, 0)]];
  const rate = Math.max(1, options.samplesPerSec ?? options.fps ?? 30);
  const steps = Math.max(2, Math.ceil(dur * rate));
  const out: Array<readonly [number, T]> = [];
  for (let i = 0; i <= steps; i += 1) {
    const p = i / steps;
    const t = Number((from + p * dur).toFixed(6));
    out.push([t, fn(t, p)]);
  }
  return out;
}
