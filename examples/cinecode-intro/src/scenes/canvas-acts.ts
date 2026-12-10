import type { CanvasDrawContext } from "cinecode";
import {
  draw3DShowcaseScene,
  drawCodeToCinemaScene,
  drawDataVizScene,
  drawProceduralWaveScene,
} from "./acts-showcase.ts";
import {
  drawAudioEngineScene,
  drawBrandLockupScene,
  drawTerminalFinaleScene,
} from "./acts-audio-finale.ts";
import { drawColdOpenScene, drawHeroRevealScene } from "./acts-open-hero.ts";
import { PALETTE, smoothstep } from "./palette.ts";
import { drawAmbientAurora, drawHudOverlay, getSpectrumAt } from "./primitives.ts";

export function drawAurora(c: CanvasDrawContext): void {
  c.ctx.fillStyle = PALETTE.bg;
  c.ctx.fillRect(0, 0, c.width, c.height);
  const intensity = typeof c.params?.intensity === "number" ? c.params.intensity : 1;
  const { rms } = getSpectrumAt(c.time);
  const masterFade = smoothstep(0, 0.8, c.time) * (1 - smoothstep(58.4, 59.95, c.time));
  drawAmbientAurora(c.ctx, c.width, c.height, c.time, intensity * masterFade, rms);
}

export function drawColdOpen(c: CanvasDrawContext): void {
  drawColdOpenScene(c.ctx, c.width, c.height, c.time);
}

export function drawHeroReveal(c: CanvasDrawContext): void {
  drawHeroRevealScene(c.ctx, c.width, c.height, c.time);
}

export function drawCodeCinema(c: CanvasDrawContext): void {
  drawCodeToCinemaScene(c.ctx, c.width, c.height, c.time);
}

export function drawProceduralWave(c: CanvasDrawContext): void {
  drawProceduralWaveScene(c.ctx, c.width, c.height, c.time);
}

export function draw3dShowcase(c: CanvasDrawContext): void {
  draw3DShowcaseScene(c.ctx, c.width, c.height, c.time);
}

export function drawDatavizShowcase(c: CanvasDrawContext): void {
  drawDataVizScene(c.ctx, c.width, c.height, c.time);
}

export function drawAudioSpectrum(c: CanvasDrawContext): void {
  drawAudioEngineScene(c.ctx, c.width, c.height, c.time);
}

export function drawTerminalFinale(c: CanvasDrawContext): void {
  drawTerminalFinaleScene(c.ctx, c.width, c.height, c.time);
}

export function drawBrandLockup(c: CanvasDrawContext): void {
  drawBrandLockupScene(c.ctx, c.width, c.height, c.time);
}

export function drawHud(c: CanvasDrawContext): void {
  drawHudOverlay(c.ctx, c.width, c.height, c.time);
}
