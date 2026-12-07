import {
  adjustment,
  audio,
  audioTrack,
  composition,
  particleClip,
  solid,
  timeline,
  track,
} from "cinecode/core";
import { PALETTE, VIDEO_DURATION, VIDEO_FPS, VIDEO_HEIGHT, VIDEO_WIDTH } from "./palette.ts";

const TRANSPARENT_LAYER = "rgba(0, 0, 0, 0.004)";

export default composition({
  name: "Cinecode Studio Intro",
  width: VIDEO_WIDTH,
  height: VIDEO_HEIGHT,
  fps: VIDEO_FPS,
  duration: VIDEO_DURATION,
  background: PALETTE.bg,
  chapters: [
    { time: 0, title: "Cold Open" },
    { time: 8, title: "Brand Reveal & Architecture" },
    { time: 16, title: "Code to Cinema" },
    { time: 26, title: "Procedural Motion Engine" },
    { time: 30, title: "Real-Time 3D Pipeline" },
    { time: 34, title: "Data Visualization" },
    { time: 38, title: "Audio Synthesis & Mastering" },
    { time: 48, title: "CLI Render & Validation" },
    { time: 54, title: "Cinecode Lockup" },
  ],
  rootTimeline: timeline([
    track("Background Atmosphere", [
      solid(PALETTE.bg, {
        name: "bg-aurora-base",
        start: 0,
        duration: VIDEO_DURATION,
        effects: [
          {
            name: "studio-aurora",
            enabled: true,
            params: { intensity: 1.0 },
          },
        ],
      }),
    ]),
    track(
      "Stardust Particles",
      [
        particleClip(
          {
            emitRate: 18,
            lifetime: 5.5,
            velocity: 28,
            gravity: -4,
            sizeStart: 3.4,
            sizeEnd: 0.6,
            colorStart: "#67e8f9",
            colorEnd: "#a855f7",
            blending: "additive",
            emitterShape: "rectangle",
            emitterWidth: VIDEO_WIDTH,
            emitterHeight: VIDEO_HEIGHT,
          },
          {
            name: "stardust-field",
            start: 5.5,
            duration: 53.0,
            width: VIDEO_WIDTH,
            height: VIDEO_HEIGHT,
          },
        ),
      ],
      { opacity: 0.48 },
    ),
    track("Editorial Acts", [
      solid(TRANSPARENT_LAYER, {
        name: "act-1-cold-open",
        start: 0,
        duration: 8,
        effects: [{ name: "studio-cold-open", enabled: true, params: {} }],
      }),
      solid(TRANSPARENT_LAYER, {
        name: "act-2-hero-reveal",
        start: 8,
        duration: 8,
        effects: [{ name: "studio-hero-reveal", enabled: true, params: {} }],
        transitionOut: { name: "slide", duration: 0.45, params: { direction: "left" } },
      }),
      solid(TRANSPARENT_LAYER, {
        name: "act-3-code-cinema",
        start: 16,
        duration: 10,
        effects: [{ name: "studio-code-cinema", enabled: true, params: {} }],
        transitionIn: { name: "slide", duration: 0.45, params: { direction: "left" } },
        transitionOut: { name: "zoom", duration: 0.4 },
      }),
      solid(TRANSPARENT_LAYER, {
        name: "act-4a-procedural",
        start: 26,
        duration: 4,
        effects: [{ name: "studio-procedural-wave", enabled: true, params: {} }],
        transitionIn: { name: "zoom", duration: 0.4 },
        transitionOut: { name: "iris-open", duration: 0.4 },
      }),
      solid(TRANSPARENT_LAYER, {
        name: "act-4b-geometry-3d",
        start: 30,
        duration: 4,
        effects: [{ name: "studio-3d-showcase", enabled: true, params: {} }],
        transitionIn: { name: "iris-open", duration: 0.4 },
        transitionOut: { name: "wipe-diagonal", duration: 0.4 },
      }),
      solid(TRANSPARENT_LAYER, {
        name: "act-4c-dataviz",
        start: 34,
        duration: 4,
        effects: [{ name: "studio-dataviz-showcase", enabled: true, params: {} }],
        transitionIn: { name: "wipe-diagonal", duration: 0.4 },
        transitionOut: { name: "crossfade", duration: 0.45 },
      }),
      solid(TRANSPARENT_LAYER, {
        name: "act-5-audio-engine",
        start: 38,
        duration: 10,
        effects: [{ name: "studio-audio-spectrum", enabled: true, params: {} }],
        transitionIn: { name: "crossfade", duration: 0.45 },
        transitionOut: { name: "slide", duration: 0.45, params: { direction: "up" } },
      }),
      solid(TRANSPARENT_LAYER, {
        name: "act-6a-cli-finale",
        start: 48,
        duration: 6,
        effects: [{ name: "studio-terminal-finale", enabled: true, params: {} }],
        transitionIn: { name: "slide", duration: 0.45, params: { direction: "up" } },
      }),
      solid(TRANSPARENT_LAYER, {
        name: "act-6b-brand-lockup",
        start: 54,
        duration: 6,
        effects: [{ name: "studio-brand-lockup", enabled: true, params: {} }],
      }),
    ]),
    track("HUD Overlay", [
      solid(TRANSPARENT_LAYER, {
        name: "studio-hud-clip",
        start: 8,
        duration: 46,
        effects: [{ name: "studio-hud", enabled: true, params: {} }],
      }),
    ]),
    track("Optical Impact Bursts", [
      adjustment({
        name: "drop-1-flare",
        start: 8.0,
        duration: 1.0,
        effects: [
          {
            name: "anamorphic-flare",
            enabled: true,
            params: { intensity: 0.42, direction: "horizontal", flareColor: PALETTE.cyan, starPoints: 4 },
          },
        ],
      }),
      adjustment({
        name: "peak-drop-flare",
        start: 42.0,
        duration: 1.0,
        effects: [
          {
            name: "anamorphic-flare",
            enabled: true,
            params: { intensity: 0.36, direction: "horizontal", flareColor: PALETTE.magenta, starPoints: 4 },
          },
        ],
      }),
      adjustment({
        name: "climax-drop-flare",
        start: 54.0,
        duration: 1.2,
        effects: [
          {
            name: "anamorphic-flare",
            enabled: true,
            params: { intensity: 0.48, direction: "horizontal", flareColor: PALETTE.cyan, starPoints: 6 },
          },
        ],
      }),
    ]),
    track("Optical Aberration", [
      adjustment({
        name: "drop-1-aberration",
        start: 8.0,
        duration: 0.2,
        effects: [
          {
            name: "chromatic-aberration",
            enabled: true,
            params: { intensity: 3.5, power: 1.5 },
          },
        ],
      }),
      adjustment({
        name: "climax-aberration",
        start: 54.0,
        duration: 0.2,
        effects: [
          {
            name: "chromatic-aberration",
            enabled: true,
            params: { intensity: 3.8, power: 1.5 },
          },
        ],
      }),
    ]),
    audioTrack("Master Music Stem", [
      audio("./media/music-bed.wav", {
        name: "music-bed-stem",
        start: 0,
        duration: VIDEO_DURATION,
        volume: 1.0,
      }),
    ]),
    audioTrack("Master SFX Stem", [
      audio("./media/sfx-hits.wav", {
        name: "sfx-hits-stem",
        start: 0,
        duration: VIDEO_DURATION,
        volume: 1.0,
      }),
    ]),
  ]),
});
