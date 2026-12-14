import { createMotionRegistry, defineMotion, resolveMotionSpec } from "cinecode";

export const hostEnterMotion = defineMotion({
  id: "host-enter",
  name: "Host Enter",
  preset: "slideUp",
  duration: 0.9,
  easing: "easeOutCubic",
  keyframes: {
    y: [
      [0, 56, "easeOutCubic"],
      [0.65, 0],
    ],
    opacity: [
      [0, 0, "easeOut"],
      [0.45, 1],
    ],
  },
});

export const hostIdleFloatMotion = defineMotion({
  id: "host-idle-float",
  name: "Host Idle Float",
  preset: "float",
  duration: 4.2,
  keyframes: {
    y: [
      [0, 0, "easeInOut"],
      [0.5, -9, "easeInOut"],
      [1, 0, "easeInOut"],
    ],
    rotation: [
      [0, -0.012, "easeInOut"],
      [0.5, 0.012, "easeInOut"],
      [1, -0.012, "easeInOut"],
    ],
  },
});

export const hostGestureAccentMotion = defineMotion({
  id: "host-gesture-accent",
  name: "Host Gesture Accent",
  preset: "squashStretch",
  duration: 0.65,
  keyframes: {
    scaleX: [
      [0, 1.03, "easeOut"],
      [0.38, 0.985, "easeInOut"],
      [0.78, 1],
    ],
    scaleY: [
      [0, 0.975, "easeOut"],
      [0.38, 1.022, "easeInOut"],
      [0.78, 1],
    ],
  },
});

export const stageCardPopMotion = defineMotion({
  id: "stage-card-pop",
  name: "Stage Card Pop",
  preset: "popIn",
  duration: 0.55,
  keyframes: {
    scale: [
      [0, 0.9, "easeOutBack"],
      [0.55, 1.02, "easeOut"],
      [1, 1],
    ],
    opacity: [
      [0, 0, "easeOut"],
      [0.45, 1],
    ],
  },
});

export const PROJECT_MOTIONS = [
  hostEnterMotion,
  hostIdleFloatMotion,
  hostGestureAccentMotion,
  stageCardPopMotion,
] as const;

export const motionRegistry = createMotionRegistry(PROJECT_MOTIONS);

function easeRatio(t: number, easing?: string): number {
  const x = Math.max(0, Math.min(1, t));
  if (easing === "easeOut" || easing === "easeOutCubic") {
    const inv = 1 - x;
    return 1 - inv * inv * inv;
  }
  if (easing === "easeOutBack") {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
  }
  if (easing === "easeInOut") {
    return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
  }
  return x;
}

export function evaluateMotionProp(motionId: string, prop: string, normalizedTime: number, fallback: number): number {
  const spec = resolveMotionSpec(motionId, motionRegistry);
  const track = spec?.keyframes?.[prop];
  if (!Array.isArray(track) || track.length === 0) return fallback;
  const clamped = Math.max(0, Math.min(1, normalizedTime));

  const points: Array<{ readonly at: number; readonly val: number; readonly easing?: string }> = [];
  for (let i = 0; i < track.length; i += 1) {
    const item = track[i];
    if (Array.isArray(item) && typeof item[0] === "number" && typeof item[1] === "number") {
      points.push({ at: item[0], val: item[1], easing: typeof item[2] === "string" ? item[2] : undefined });
    }
  }
  if (points.length === 0) return fallback;
  if (clamped <= points[0]!.at) return points[0]!.val;
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]!;
    const b = points[i + 1]!;
    if (clamped <= b.at) {
      const span = Math.max(1e-6, b.at - a.at);
      const localT = easeRatio((clamped - a.at) / span, a.easing ?? spec?.easing);
      return a.val + (b.val - a.val) * localT;
    }
  }
  return points[points.length - 1]!.val;
}
