import { defineMain, VISEME_CODES } from "cinecode";
import { DURATION } from "./src/theme.ts";

export default defineMain({
  audio: [
    {
      id: "narration",
      src: "SQL-NULL.m4a",
      duration: DURATION,
      sampleRate: 48000,
      channels: 2,
      gain: 1,
    },
  ],
  characters: [
    {
      id: "aarav",
      name: "Aarav Studio Presenter",
      file: "./src/character/host-component.ts",
      componentId: "HostPresenter",
      rigRoot: "torso-rig",
      mouthVisemes: [...VISEME_CODES],
      assetTags: ["presenter", "lipsync", "body-motion"],
      motionRefs: ["host-enter", "host-idle-float", "host-gesture-accent", "stage-card-pop"],
    },
  ],
  motions: [
    {
      id: "host-enter",
      name: "Host Enter",
      preset: "slideUp",
      duration: 0.9,
      easing: "easeOutCubic",
    },
    {
      id: "host-idle-float",
      name: "Host Idle Float",
      preset: "float",
      duration: 4.2,
    },
    {
      id: "host-gesture-accent",
      name: "Host Gesture Accent",
      preset: "squashStretch",
      duration: 0.65,
    },
    {
      id: "stage-card-pop",
      name: "Stage Card Pop",
      preset: "popIn",
      duration: 0.55,
    },
  ],
  scenes: [
    {
      id: "presenter-stage",
      name: "SQL NULL Presenter Stage",
      file: "./src/scenes/presenter-scene.ts",
      duration: DURATION,
      characterRefs: ["aarav"],
      motionRefs: ["host-enter", "host-idle-float", "host-gesture-accent", "stage-card-pop"],
    },
  ],
  timelines: [
    {
      id: "main",
      name: "SQL NULL Lip Sync",
      sceneRefs: ["presenter-stage"],
      audioRef: ["narration"],
      characterRefs: ["aarav"],
      motionRefs: ["host-enter", "host-idle-float", "host-gesture-accent", "stage-card-pop"],
      duration: DURATION,
    },
  ],
});
