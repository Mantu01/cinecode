import { defineConfig } from "cinecode";

export default defineConfig({
  schemaVersion: 2,
  project: {
    entry: "./main.{{EXT}}",
    sourceDir: "./src",
    mediaDir: "./media",
    outputDir: "./output",
    cacheDir: "./.cinecode/cache",
  },
  video: {
    width: {{WIDTH}},
    height: {{HEIGHT}},
    fps: {{FPS}},
    background: "#0f172a",
  },
  render: {
    format: "mp4",
    quality: "final",
    codec: "h264",
  },
});
