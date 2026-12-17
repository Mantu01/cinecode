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
    width: 1080,
    height: 1920,
    fps: 30,
    defaultDuration: 74.4,
    background: "#f6f1e7",
    lang: "en",
  },
  render: {
    fps: 30,
    resolution: "vertical-1080",
    format: "mp4",
    quality: "final",
    codec: "h264",
    crf: 16,
    preset: "medium",
    content: "graphics",
    concurrency: 3,
    overwrite: true,
    audioCodec: "aac",
    audioBitrate: 320,
    colorManagement: {
      workingColorSpace: "srgb",
      outputColorSpace: "srgb",
      enabled: false,
    },
    dither: "blue-noise",
    seed: 2026,
  },
  audio: {
    sampleRate: 48000,
    channels: 2,
    masterVolume: 1,
    loudness: "off",
  },
  autoDiscoverPlugins: false,
});
