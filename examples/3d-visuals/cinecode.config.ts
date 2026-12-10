import { defineConfig } from "cinecode";

export default defineConfig({
  schemaVersion: 2,
  project: {
    entry: "./main.ts",
    sourceDir: "./src",
    mediaDir: "./media",
    outputDir: "./output",
    cacheDir: "./.cinecode/cache",
  },
  video: {
    width: 3840,
    height: 2160,
    fps: 30,
    defaultDuration: 15,
    background: "#06080f",
    lang: "en",
  },
  render: {
    fps: 30,
    resolution: "4k",
    format: "mp4",
    quality: "final",
    codec: "h264",
    crf: 15,
    preset: "slow",
    content: "graphics",
    concurrency: 2,
    overwrite: true,
    seed: 2026,
  },
  dev: {
    port: 4173,
    host: "127.0.0.1",
    hmr: true,
    open: false,
  },
  autoDiscoverPlugins: false,
});
