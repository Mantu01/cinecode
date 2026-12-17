import type { CharacterEntry, Composition, TransitionRef } from "../core/types/index.js";
import type { ComponentRegistry } from "../core/define/component-registry.js";
import type { MotionRegistry } from "../core/define/motion-presets.js";
import { validateComposition } from "../core/validation/index.js";
import { createError, ErrorCode } from "../errors/index.js";
import { resolveLayoutPass, resolveUnitsPass } from "./layout-passes.js";
import { lowerEffects, lowerTimeRemap, resolveAirSeconds, type LowerableEffectRef } from "./lower-advanced.js";
import { lowerMotionAndKeyframes, resolveAirMotionBindings } from "./lower-motion.js";
import { resolveAudioPass } from "./passes/audio.js";
import { resolveEditsPass } from "./passes/edits.js";
import { resolveTimePass } from "./passes/time.js";
import { resolveTransitionsPass } from "./passes/transitions.js";
import type { AirDocument, AirNode, AirTimeValue } from "./schema.js";

export type AirCompilerPass = (air: AirDocument) => AirDocument;

export interface AirCompileOptions {
  readonly componentRegistry?: ComponentRegistry;
  readonly motionRegistry?: MotionRegistry;
  readonly characters?: ReadonlyMap<string, CharacterEntry>;
}

export const resolveUnits: AirCompilerPass = (air) => resolveUnitsPass(air);
export const resolveLayout: AirCompilerPass = (air) => resolveLayoutPass(air);
export const resolveEdits: AirCompilerPass = (air) => resolveEditsPass(air);
export const resolveTime: AirCompilerPass = (air) => resolveTimePass(air);
export const resolveTransitions: AirCompilerPass = (air) => resolveTransitionsPass(air);
export const resolveAudio: AirCompilerPass = (air) => resolveAudioPass(air);

export const AIR_PASS_PIPELINE: readonly AirCompilerPass[] = [
  resolveUnits,
  resolveLayout,
  resolveEdits,
  resolveTime,
  resolveTransitions,
  resolveAudio,
];

export function runAirPasses(air: AirDocument): AirDocument {
  let current = air;
  for (const pass of AIR_PASS_PIPELINE) {
    current = pass(current);
  }
  return current;
}

export function assertValidLoweredComposition(
  comp: Composition,
  options?: AirCompileOptions,
): void {
  const validation = validateComposition(comp, { componentRegistry: options?.componentRegistry });
  if (!validation.valid) {
    const msg = validation.errors[0]?.message ?? "invalid lowered composition";
    throw createError(ErrorCode.CC1305, { pointer: "/", reason: msg });
  }
}

export function lowerTransitionRef(
  marker: { readonly name: string; readonly duration: AirTimeValue; readonly params?: Record<string, unknown> } | undefined,
  fps: number,
): TransitionRef | undefined {
  if (!marker) return undefined;
  return {
    name: marker.name,
    duration: resolveAirSeconds(marker.duration, fps, 1),
    ...(marker.params ? { params: marker.params as TransitionRef["params"] } : {}),
  };
}

export function buildCommonProps(
  node: Exclude<AirNode, { type: "transition" }>,
  fps: number,
  duration: number,
  compileOptions?: AirCompileOptions,
) {
  const start = resolveAirSeconds(node.at ?? node.start, fps, 0);
  if (node.characterRef && compileOptions?.characters && !compileOptions.characters.has(node.characterRef.toLowerCase())) {
    throw createError(ErrorCode.CC3007, {
      kind: "character",
      id: node.characterRef,
      available: [...compileOptions.characters.values()].map((c) => c.id).join(", ") || "none",
    });
  }
  const motionBindings = resolveAirMotionBindings(node.motionRef, compileOptions?.motionRegistry, fps, duration);
  const rawIn = lowerTransitionRef(node.transitionIn, fps);
  const rawOut = lowerTransitionRef(node.transitionOut, fps);
  const baseVisual = {
    ...(node.opacity !== undefined ? { opacity: node.opacity } : {}),
    ...(node.position ? { x: Number(node.position.x), y: Number(node.position.y) } : {}),
    ...(node.z !== undefined ? { z: node.z } : {}),
    ...(node.scale !== undefined ? { scale: node.scale } : {}),
    ...(node.scaleZ !== undefined ? { scaleZ: node.scaleZ } : {}),
    ...(node.rotation !== undefined ? { rotation: node.rotation } : {}),
    ...(node.rotateX !== undefined ? { rotateX: node.rotateX } : {}),
    ...(node.rotateY !== undefined ? { rotateY: node.rotateY } : {}),
    ...(node.rotateZ !== undefined ? { rotateZ: node.rotateZ } : {}),
    ...(node.perspective !== undefined ? { perspective: node.perspective } : {}),
  };
  const mergedRawKeyframes = motionBindings?.keyframes || node.keyframes
    ? { ...(motionBindings?.keyframes ?? {}), ...(node.keyframes ?? {}) }
    : undefined;
  const motion = lowerMotionAndKeyframes({
    rawKeyframes: mergedRawKeyframes,
    transitionIn: rawIn,
    transitionOut: rawOut,
    baseVisual,
    duration,
    fps,
  });
  const mergedEffects = motionBindings?.effects || node.effects
    ? ([...(motionBindings?.effects ?? []), ...(node.effects ?? [])] as readonly LowerableEffectRef[])
    : undefined;
  const effects = lowerEffects(mergedEffects, fps);
  const timeRemap = lowerTimeRemap(node.timeRemap, fps);
  const hasExplicitRigTransform =
    motionBindings?.transform !== undefined ||
    node.transform !== undefined ||
    node.pivot !== undefined ||
    node.pivotUnit !== undefined ||
    node.skewX !== undefined ||
    node.skewY !== undefined ||
    node.z !== undefined ||
    node.rotateX !== undefined ||
    node.rotateY !== undefined ||
    node.rotateZ !== undefined ||
    node.scaleZ !== undefined ||
    node.perspective !== undefined;
  const transform = hasExplicitRigTransform
    ? {
        ...(motionBindings?.transform ?? {}),
        ...(node.transform ?? {}),
        ...(node.position ? { x: Number(node.position.x), y: Number(node.position.y) } : {}),
        ...(node.z !== undefined ? { z: node.z } : {}),
        ...(node.scale !== undefined ? { scaleX: node.scale, scaleY: node.scale } : {}),
        ...(node.scaleZ !== undefined ? { scaleZ: node.scaleZ } : {}),
        ...(node.rotation !== undefined ? { rotation: node.rotation } : {}),
        ...(node.rotateX !== undefined ? { rotateX: node.rotateX } : {}),
        ...(node.rotateY !== undefined ? { rotateY: node.rotateY } : {}),
        ...(node.rotateZ !== undefined ? { rotateZ: node.rotateZ } : {}),
        ...(node.perspective !== undefined ? { perspective: node.perspective } : {}),
        ...(node.anchor !== undefined ? { anchor: node.anchor } : {}),
        ...(node.pivot !== undefined ? { pivot: node.pivot } : {}),
        ...(node.pivotUnit !== undefined ? { pivotUnit: node.pivotUnit } : {}),
        ...(node.skewX !== undefined ? { skewX: node.skewX } : {}),
        ...(node.skewY !== undefined ? { skewY: node.skewY } : {}),
      }
    : undefined;
  return {
    start,
    duration,
    ...(node.id !== undefined ? { id: node.id } : {}),
    ...(node.parentId !== undefined ? { parentId: node.parentId } : {}),
    ...(node.attachBone !== undefined ? { attachBone: node.attachBone } : {}),
    ...(node.zIndex !== undefined ? { zIndex: node.zIndex } : {}),
    ...(node.staticCache !== undefined ? { staticCache: node.staticCache } : {}),
    ...(node.cacheStrategy !== undefined ? { cacheStrategy: node.cacheStrategy } : {}),
    ...baseVisual,
    ...(transform !== undefined ? { transform } : {}),
    ...(node.blend !== undefined ? { blend: node.blend } : {}),
    ...(node.blendMode !== undefined ? { blendMode: node.blendMode } : {}),
    ...(node.mask !== undefined ? { mask: node.mask } : {}),
    ...(node.matte !== undefined ? { matte: node.matte } : {}),
    ...(effects !== undefined ? { effects } : {}),
    ...(timeRemap !== undefined ? { timeRemap } : {}),
    ...(node.timeStep !== undefined ? { timeStep: node.timeStep } : {}),
    ...(node.holdFrames !== undefined ? { holdFrames: node.holdFrames } : {}),
    ...(node.timeScale !== undefined ? { timeScale: node.timeScale } : {}),
    ...(node.loop !== undefined ? { loop: node.loop } : {}),
    ...(node.muted !== undefined ? { muted: node.muted } : {}),
    ...(node.depth !== undefined ? { depth: node.depth } : {}),
    ...(node.angle !== undefined ? { angle: node.angle } : {}),
    ...(node.parallax !== undefined ? { parallax: node.parallax } : {}),
    ...(node.motionBlur !== undefined ? { motionBlur: node.motionBlur } : {}),
    ...(motion.keyframes ? { keyframes: motion.keyframes } : {}),
    ...(motion.transitionIn ? { transitionIn: motion.transitionIn } : {}),
    ...(motion.transitionOut ? { transitionOut: motion.transitionOut } : {}),
  };
}
