import { defineMain } from "cinecode";

export default defineMain({
  audio: [
    {
      id: "soundtrack",
      file: "./src/audio/build-soundtrack.ts",
      duration: 60,
    },
  ],
  timelines: [
    {
      id: "main",
      file: "./src/scenes/intro-timeline.ts",
      audioRef: ["soundtrack"],
      duration: 60,
    },
  ],
});
