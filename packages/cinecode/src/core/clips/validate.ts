import type {
  EffectRef,
  KeyframeMap,
  KeyframeProp,
  MaskProps,
  MatteProps,
  TransitionRef,
  VisualProps,
} from "../types/clips.js";
import type { BlendMode, Transform } from "../types/visual.js";
import { createError, ErrorCode } from "../../errors/index.js";
import { listTransitions } from "../../extensions/index.js";
import { BUILTIN_TRANSITION_NAMES } from "../../transitions/index.js";

export const COMMON_VISUAL_KEYS: readonly string[] = [
  "start",
  "end",
  "duration",
  "id",
  "name",
  "parentId",
  "transform",
  "opacity",
  "blend",
  "blendMode",
  "mask",
  "matte",
  "effects",
  "dropShadow",
  "transitionIn",
  "transitionOut",
  "keyframes",
  "motionBlur",
  "timeStep",
  "holdFrames",
  "timeScale",
  "loop",
  "muted",
  "depth",
  "angle",
  "parallax",
  "timeRemap",
  "attachBone",
  "zIndex",
  "staticCache",
  "cacheStrategy",
  "x",
  "y",
  "z",
  "scale",
  "rotation",
  "rotateX",
  "rotateY",
  "rotateZ",
  "scaleX",
  "scaleY",
  "scaleZ",
  "perspective",
];

export type WithVisual = VisualProps & {
  readonly transform?: Transform;
  readonly opacity?: number;
  readonly blend?: BlendMode;
  readonly mask?: MaskProps;
  readonly matte?: MatteProps;
  readonly effects?: readonly EffectRef[];
  readonly transitionIn?: TransitionRef;
  readonly transitionOut?: TransitionRef;
  readonly keyframes?: readonly KeyframeProp[] | KeyframeMap;
  readonly name?: string;
};

export function validateTransition(trans: TransitionRef): void {
  if (typeof trans === "object" && trans && trans.name) {
    const registered = listTransitions();
    if (!registered.includes(trans.name) && !BUILTIN_TRANSITION_NAMES.includes(trans.name)) {
      throw createError(ErrorCode.CC3007, {
        kind: "transition",
        id: trans.name,
        available: registered.join(", "),
      });
    }
  }
}

export function assertKnownKeys(
  options: Record<string, unknown> | undefined,
  allowed: readonly string[],
  kind: string,
): void {
  if (!options) return;
  if (typeof options !== "object" || Array.isArray(options)) {
    throw createError(ErrorCode.CC1012, { reason: `${kind} options must be a plain object` });
  }
  for (const key of Object.keys(options)) {
    if (!allowed.includes(key)) {
      throw createError(ErrorCode.CC1014, {
        kind: `${kind} option`,
        name: key,
        available: allowed.join(", "),
      });
    }
  }
}

export function validateClipOptions(options: Record<string, unknown>, validKeys: readonly string[], clipType: string): void {
  assertKnownKeys(options, validKeys, clipType);
  if ("transitionIn" in options && options.transitionIn) {
    validateTransition(options.transitionIn as TransitionRef);
  }
  if ("transitionOut" in options && options.transitionOut) {
    validateTransition(options.transitionOut as TransitionRef);
  }
  if ("start" in options && options.start !== undefined) {
    if (typeof options.start === "number" && (options.start < 0 || !Number.isFinite(options.start))) {
      throw createError(ErrorCode.CC1012, { reason: `start must be non-negative, got ${options.start}` });
    }
  }
  if ("duration" in options && options.duration !== undefined) {
    if (typeof options.duration === "number" && (options.duration <= 0 || !Number.isFinite(options.duration))) {
      throw createError(ErrorCode.CC1012, { reason: `duration must be positive, got ${options.duration}` });
    }
  }
}
