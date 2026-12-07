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
  binaries: {
    ffmpegPath: "../../node_modules/.pnpm/@ffmpeg-installer+win32-x64@4.1.0/node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe",
    ffprobePath: "../../node_modules/.pnpm/@ffprobe-installer+win32-x64@5.1.0/node_modules/@ffprobe-installer/win32-x64/ffprobe.exe",
  },
  plugins: [
    {
      source: "./src/plugins/studio-fx.ts",
      enabled: true,
    },
  ],
  autoDiscoverPlugins: false,
});
