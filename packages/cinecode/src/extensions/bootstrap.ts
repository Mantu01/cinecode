import { BUILTIN_EFFECTS, type EffectProcessor } from "../effects/engine.js";
import { ANIME_EFFECTS } from "../effects/anime.js";
import { BUILTIN_TRANSITIONS, type TransitionProcessor } from "../transitions/engine.js";
import { anamorphicFlareEffect, filmBorderEffect } from "../effects/film-border.js";
import { bloomEffect, depthOfFieldEffect } from "../effects/optics.js";
import { boxBlurEffect, denoiseEffect, gaussianBlurEffect, sharpenEffect } from "../effects/filters.js";
import { chromaKeyEffect, colorGradingEffect, rgbCurvesEffect } from "../effects/color-adjust.js";
import { chromaticAberrationEffect, glitchEffect } from "../effects/glitch.js";
import { filmGrainEffect, filmScratchEffect } from "../effects/film-aging.js";
import { kenBurnsEffect } from "../effects/ken-burns.js";
import { lightLeakEffect } from "../effects/light-leak.js";
import { lutEffect } from "../effects/lut.js";
import { neonGlowEffect } from "../effects/neon-glow.js";
import { overlayEffect } from "../effects/overlay.js";
import { vignetteEffect } from "../effects/vignette.js";
import { bulgeEffect } from "../renderer/postprocess.js";
import {
  dissolveTransition,
  fadeToWhiteTransition,
  fadeTransition,
  spinTransitionProcessor,
  zoomTransitionProcessor,
} from "../transitions/presets.js";
import {
  curveWipeTransition,
  diagonalWipeTransition,
  irisCloseTransition,
  irisOpenTransition,
} from "../transitions/shapes.js";
import { reverbProcessor } from "../audio/reverb.js";
import { ExtensionRegistry, type AudioProcessorExtension } from "./registry.js";
import { isVerbose } from "../observability/index.js";

export const EXTENSION_REGISTRY_VERSION = "1";

export const BUILTIN_EFFECT_PROCESSORS: readonly EffectProcessor[] = [
  ...BUILTIN_EFFECTS,
  ...ANIME_EFFECTS,
  bloomEffect,
  boxBlurEffect,
  gaussianBlurEffect,
  chromaKeyEffect,
  chromaticAberrationEffect,
  colorGradingEffect,
  denoiseEffect,
  depthOfFieldEffect,
  filmBorderEffect,
  anamorphicFlareEffect,
  filmGrainEffect,
  filmScratchEffect,
  glitchEffect,
  kenBurnsEffect,
  lightLeakEffect,
  lutEffect,
  neonGlowEffect,
  overlayEffect,
  rgbCurvesEffect,
  sharpenEffect,
  vignetteEffect,
  bulgeEffect,
];

export const BUILTIN_TRANSITION_PROCESSORS: readonly TransitionProcessor[] = [
  ...BUILTIN_TRANSITIONS,
  dissolveTransition,
  fadeTransition,
  fadeToWhiteTransition,
  irisOpenTransition,
  irisCloseTransition,
  spinTransitionProcessor,
  diagonalWipeTransition,
  curveWipeTransition,
  zoomTransitionProcessor,
];

export const BUILTIN_EFFECT_NAMES: readonly string[] = BUILTIN_EFFECT_PROCESSORS.map(
  (processor) => processor.name,
).sort();

export const BUILTIN_TRANSITION_NAMES: readonly string[] = BUILTIN_TRANSITION_PROCESSORS.map(
  (processor) => processor.name,
).sort();

export const BUILTIN_EXTENSION_INVENTORY = Object.freeze({
  version: EXTENSION_REGISTRY_VERSION,
  effects: BUILTIN_EFFECT_NAMES,
  transitions: BUILTIN_TRANSITION_NAMES,
  audioProcessors: Object.freeze([reverbProcessor.name]),
});

export function createBuiltinRegistry(options: { readonly log?: boolean } = {}): ExtensionRegistry {
  const registry = new ExtensionRegistry();
  for (const processor of BUILTIN_EFFECT_PROCESSORS) {
    registry.register<EffectProcessor>("effect", processor.name, processor);
  }
  for (const processor of BUILTIN_TRANSITION_PROCESSORS) {
    registry.register<TransitionProcessor>("transition", processor.name, processor);
  }
  registry.register<AudioProcessorExtension>("audioProcessor", reverbProcessor.name, reverbProcessor);

  if (options.log !== false && isVerbose()) {
    process.stderr.write(
      `cinecode: extension registry v${EXTENSION_REGISTRY_VERSION}: ${BUILTIN_EFFECT_NAMES.length} effects, ${BUILTIN_TRANSITION_NAMES.length} transitions\n`,
    );
  }
  return registry;
}
