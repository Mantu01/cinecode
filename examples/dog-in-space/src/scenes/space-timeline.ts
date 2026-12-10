import {
  adjustment,
  canvasClip,
  composition,
  particleClip,
  timeline,
  track,
} from "cinecode/core";
import { VIDEO_DURATION, VIDEO_FPS, VIDEO_HEIGHT, VIDEO_WIDTH } from "../scene/math.ts";

export default composition({
  name: "Paws In Space",
  width: VIDEO_WIDTH,
  height: VIDEO_HEIGHT,
  fps: VIDEO_FPS,
  duration: VIDEO_DURATION,
  background: "#0f172e",
  chapters: [
    { time: 0, title: "Moonwalk & Liftoff" },
    { time: 5, title: "Saturn Rings" },
    { time: 10.2, title: "UFO Beam & Orbits" },
    { time: 15.2, title: "Cosmic Reunion" },
  ],
  rootTimeline: timeline([
    track("Space Dogs World", [
      canvasClip({
        name: "space-dogs-main",
        module: "./src/scene/canvas-entry.ts",
        exportName: "drawSpaceDogs",
        width: VIDEO_WIDTH,
        height: VIDEO_HEIGHT,
        start: 0,
        duration: VIDEO_DURATION,
      }),
    ]),
    track(
      "Cosmic Stardust",
      [
        particleClip(
          {
            emitRate: 14,
            lifetime: 4.5,
            velocity: 22,
            gravity: -2,
            sizeStart: 3.0,
            sizeEnd: 0.5,
            colorStart: "#ffe28a",
            colorEnd: "#7dd3fc",
            blending: "additive",
            emitterShape: "rectangle",
            emitterWidth: VIDEO_WIDTH,
            emitterHeight: VIDEO_HEIGHT,
          },
          {
            name: "space-stardust",
            start: 0.3,
            duration: 19.2,
            width: VIDEO_WIDTH,
            height: VIDEO_HEIGHT,
          },
        ),
      ],
      { opacity: 0.42 },
    ),
    track("Optical Polish", [
      adjustment({
        name: "soft-bloom",
        start: 0,
        duration: VIDEO_DURATION,
        effects: [
          {
            name: "bloom",
            enabled: true,
            params: { threshold: 0.84, intensity: 0.22, blurRadius: 22 },
          },
          {
            name: "vignette",
            enabled: true,
            params: { amount: 0.28, softness: 0.65, offset: 0.72, color: "#070b18" },
          },
        ],
      }),
    ]),
  ]),
});
