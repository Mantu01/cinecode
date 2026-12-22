import { defineMain } from "cinecode";

export default defineMain({
  audio: [
    {
      id: "soundtrack",
      file: "./src/audio/build-soundtrack.ts",
      duration: 10,
    },
  ],
  timelines: [
    {
      id: "main",
      name: "Golden Hour City Walk 360",
      file: "./src/scenes/city-walk.ts",
      audioRef: ["soundtrack"],
      duration: 10,
    },
  ],
});
