import { defineMain } from "cinecode";

export default defineMain({
  audio: [
    {
      id: "soundtrack",
      file: "./src/audio/build-soundtrack.ts",
      duration: 20,
    },
  ],
  timelines: [
    {
      id: "main",
      file: "./src/scenes/space-timeline.ts",
      audioRef: ["soundtrack"],
      duration: 20,
    },
  ],
});
