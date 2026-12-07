import { PLUGIN_API_VERSION, defineEffect, type CinecodePlugin } from "cinecode";
import { getSpectrumAt, drawAmbientAurora, drawHudOverlay } from "../scenes/primitives.ts";
import { drawColdOpenScene, drawHeroRevealScene } from "../scenes/acts-open-hero.ts";
import {
  draw3DShowcaseScene,
  drawCodeToCinemaScene,
  drawDataVizScene,
  drawProceduralWaveScene,
} from "../scenes/acts-showcase.ts";
import {
  drawAudioEngineScene,
  drawBrandLockupScene,
  drawTerminalFinaleScene,
} from "../scenes/acts-audio-finale.ts";
import { smoothstep } from "../scenes/palette.ts";

const studioAurora = defineEffect({
  name: "studio-aurora",
  cost: "light",
  params: {
    intensity: { default: 1.0, type: "number" },
  },
  process(input, params) {
    const intensity = Number(params.intensity ?? 1.0);
    const { rms } = getSpectrumAt(input.time);
    const masterFade = smoothstep(0, 0.8, input.time) * (1 - smoothstep(58.4, 59.95, input.time));
    drawAmbientAurora(input.ctx, input.width, input.height, input.time, intensity * masterFade, rms);
  },
});

const studioColdOpen = defineEffect({
  name: "studio-cold-open",
  cost: "medium",
  params: {},
  process(input) {
    drawColdOpenScene(input.ctx, input.width, input.height, input.time);
  },
});

const studioHeroReveal = defineEffect({
  name: "studio-hero-reveal",
  cost: "medium",
  params: {},
  process(input) {
    drawHeroRevealScene(input.ctx, input.width, input.height, input.time);
  },
});

const studioCodeCinema = defineEffect({
  name: "studio-code-cinema",
  cost: "medium",
  params: {},
  process(input) {
    drawCodeToCinemaScene(input.ctx, input.width, input.height, input.time);
  },
});

const studioProceduralWave = defineEffect({
  name: "studio-procedural-wave",
  cost: "medium",
  params: {},
  process(input) {
    drawProceduralWaveScene(input.ctx, input.width, input.height, input.time);
  },
});

const studio3dShowcase = defineEffect({
  name: "studio-3d-showcase",
  cost: "heavy",
  params: {},
  process(input) {
    draw3DShowcaseScene(input.ctx, input.width, input.height, input.time);
  },
});

const studioDatavizShowcase = defineEffect({
  name: "studio-dataviz-showcase",
  cost: "medium",
  params: {},
  process(input) {
    drawDataVizScene(input.ctx, input.width, input.height, input.time);
  },
});

const studioAudioSpectrum = defineEffect({
  name: "studio-audio-spectrum",
  cost: "medium",
  params: {},
  process(input) {
    drawAudioEngineScene(input.ctx, input.width, input.height, input.time);
  },
});

const studioTerminalFinale = defineEffect({
  name: "studio-terminal-finale",
  cost: "medium",
  params: {},
  process(input) {
    drawTerminalFinaleScene(input.ctx, input.width, input.height, input.time);
  },
});

const studioBrandLockup = defineEffect({
  name: "studio-brand-lockup",
  cost: "medium",
  params: {},
  process(input) {
    drawBrandLockupScene(input.ctx, input.width, input.height, input.time);
  },
});

const studioHud = defineEffect({
  name: "studio-hud",
  cost: "light",
  params: {},
  process(input) {
    drawHudOverlay(input.ctx, input.width, input.height, input.time);
  },
});

const CUSTOM_EFFECTS = [
  studioAurora,
  studioColdOpen,
  studioHeroReveal,
  studioCodeCinema,
  studioProceduralWave,
  studio3dShowcase,
  studioDatavizShowcase,
  studioAudioSpectrum,
  studioTerminalFinale,
  studioBrandLockup,
  studioHud,
] as const;

const studioFxPlugin: CinecodePlugin = {
  manifest: {
    name: "cinecode-intro-studio-fx",
    version: "1.0.0",
    kind: "effect",
    apiVersion: `^${PLUGIN_API_VERSION}`,
    permissions: ["frame:process"],
    description: "Custom procedural cinema graphics effects for cinecode-intro",
  },
  effects: CUSTOM_EFFECTS,
  setup(context) {
    for (const fx of CUSTOM_EFFECTS) {
      context.registerEffect?.(fx);
    }
  },
};

export default studioFxPlugin;
