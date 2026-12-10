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
    width: 1920,
    height: 1080,
    fps: 60,
    defaultDuration: 60,
    background: "#05070e",
    lang: "en",
  },
  render: {
    fps: 60,
    resolution: "1080p",
    format: "mp4",
    quality: "final",
    codec: "h264",
    crf: 15,
    preset: "slow",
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
