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
    defaultDuration: 10,
    background: "#0b1220",
    lang: "en",
  },
  render: {
    fps: 30,
    resolution: "1080x1920",
    format: "mp4",
    quality: "final",
    codec: "h264",
    crf: 15,
    preset: "slow",
    content: "graphics",
    concurrency: 2,
    overwrite: true,
    audioCodec: "aac",
    audioBitrate: 320,
    colorManagement: {
      workingColorSpace: "srgb",
      outputColorSpace: "srgb",
      enabled: false,
    },
    dither: "blue-noise",
    seed: 20261218,
  },
  audio: {
    sampleRate: 48000,
    channels: 2,
    masterVolume: 1,
    loudness: "off",
  },
  autoDiscoverPlugins: false,
});
