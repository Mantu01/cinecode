import {
  COLOR_SPACES,
  ENCODER_PRESETS,
  HARDWARE_ACCELERATION,
  PLATFORM_PRESETS,
  QUALITY_SETTINGS,
} from "../../config/zod-schema.js";
import { DEFAULTS } from "../../config/defaults.js";
import { ALL_AUDIO_CODECS, ALL_VIDEO_CODECS, GIF_DITHER_MODES } from "../../core/output-formats.js";
import { OUTPUT_FORMATS, STILL_FORMATS } from "../../core/output-plan.js";
import type { CommandOptionSpec } from "./types.js";

const TARGET_SELECTOR_OPTIONS: readonly CommandOptionSpec[] = [
  { name: "file", flags: "--file <path>", description: "Standalone composition file (file mode)", type: "path", group: "Target", default: undefined },
  { name: "composition", flags: "-c, --composition <name>", description: "Composition name (requires --file)", type: "string", group: "Target", default: undefined, requires: ["file"] },
  { name: "timeline", flags: "--timeline <id>", description: "Timeline id from main.ts", type: "string", group: "Target", default: undefined },
  { name: "scene", flags: "--scene <id>", description: "Scene id from main.ts", type: "string", group: "Target", default: undefined },
];

const DEV_EFFECTS_OPTION: CommandOptionSpec = {
  name: "effects",
  flags: "--effects <mode>",
  description: "Preview effects mode: auto, full, fast, off",
  type: "enum",
  choices: ["auto", "full", "fast", "off"],
  group: "Audio & Color",
  default: "auto",
};

const PREVIEW_SERVER_OPTIONS: readonly CommandOptionSpec[] = [
  { name: "port", flags: "-p, --port <number>", description: "Port to listen on", type: "number", bounds: { min: 1, max: 65535 }, group: "Server & Studio", default: DEFAULTS.dev.port },
  { name: "host", flags: "--host <host>", description: "Host to bind", type: "string", group: "Server & Studio", default: DEFAULTS.dev.host },
  { name: "open", flags: "--open", description: "Open the preview in the browser", type: "boolean", group: "Server & Studio", default: DEFAULTS.dev.open },
  { name: "allowNetwork", flags: "--allow-network", description: "Allow binding beyond loopback (warns)", type: "boolean", group: "Server & Studio", default: false },
];

export const DEV_OPTIONS: readonly CommandOptionSpec[] = [
  ...TARGET_SELECTOR_OPTIONS,
  DEV_EFFECTS_OPTION,
  ...PREVIEW_SERVER_OPTIONS,
  { name: "noHmr", flags: "--no-hmr", description: "Disable the HMR socket push", type: "boolean", group: "Server & Studio", default: false },
  { name: "preview", flags: "--preview", description: "Start in read-only preview mode", type: "boolean", group: "Server & Studio", default: false },
  { name: "readOnly", flags: "--read-only", description: "Disable all disk writes inside the project tree", type: "boolean", group: "Server & Studio", default: false },
  { name: "readonly", flags: "--readonly", description: "Alias for --read-only", type: "boolean", group: "Server & Studio", hidden: true, default: false },
];

export const PREVIEW_OPTIONS: readonly CommandOptionSpec[] = [
  ...TARGET_SELECTOR_OPTIONS,
  DEV_EFFECTS_OPTION,
  ...PREVIEW_SERVER_OPTIONS,
];

export const RENDER_OPTIONS: readonly CommandOptionSpec[] = [
  ...TARGET_SELECTOR_OPTIONS,
  { name: "all", flags: "--all", description: "Render all timelines declared in main.ts", type: "boolean", group: "Target", default: false },
  { name: "out", flags: "-o, --out <path>", description: "Output file or directory path", type: "path", group: "Target", default: undefined },
  { name: "range", flags: "--frames <range>", description: "Frame range to render (e.g. 0-100)", type: "string", group: "Target", default: undefined },
  { name: "rangeFlag", flags: "--range <range>", description: "Alias for --frames", type: "string", group: "Target", hidden: true, default: undefined },
  { name: "from", flags: "--from <frame|time>", description: "Start frame or time override", type: "string", group: "Target", default: undefined },
  { name: "time", flags: "--time <time>", description: "Alias for --from", type: "string", group: "Target", hidden: true, default: undefined },
  { name: "to", flags: "--to <frame|time>", description: "End frame or time override", type: "string", group: "Target", default: undefined },

  { name: "format", flags: "--format <format>", description: `Output container format: ${OUTPUT_FORMATS.join(", ")}`, type: "enum", choices: OUTPUT_FORMATS, group: "Format & Encoding", default: undefined },
  { name: "preset", flags: "--preset <id>", description: `Platform delivery preset: ${PLATFORM_PRESETS.join(", ")}`, type: "enum", choices: PLATFORM_PRESETS, group: "Format & Encoding", default: undefined },
  { name: "quality", flags: "-q, --quality <level>", description: `Output quality level: ${QUALITY_SETTINGS.join(", ")}`, type: "enum", choices: QUALITY_SETTINGS, group: "Format & Encoding", default: undefined },
  { name: "preview", flags: "--preview", description: "Render preview quality with .preview suffix", type: "boolean", group: "Format & Encoding", default: false },
  { name: "fps", flags: "--fps <number>", description: "Framerate override", type: "number", bounds: { min: 1, max: 120 }, group: "Format & Encoding", default: undefined },
  { name: "resolution", flags: "--resolution <WxH>", description: "Resolution override (e.g. 1920x1080)", type: "string", group: "Format & Encoding", default: undefined },
  { name: "width", flags: "--width <number>", description: "Output width in pixels", type: "number", bounds: { min: 1 }, group: "Format & Encoding", default: undefined },
  { name: "height", flags: "--height <number>", description: "Output height in pixels", type: "number", bounds: { min: 1 }, group: "Format & Encoding", default: undefined },
  { name: "codec", flags: "--codec <codec>", description: `Video codec: ${ALL_VIDEO_CODECS.join(", ")}`, type: "enum", choices: ALL_VIDEO_CODECS, group: "Format & Encoding", default: undefined },
  { name: "crf", flags: "--crf <number>", description: "Constant rate factor (0-63)", type: "number", bounds: { min: 0, max: 63 }, group: "Format & Encoding", default: undefined },
  { name: "bitrate", flags: "--bitrate <rate>", description: "Target video bitrate (e.g. 5000k)", type: "string", group: "Format & Encoding", default: undefined },
  { name: "alpha", flags: "--alpha", description: "Preserve alpha channel on supported formats", type: "boolean", group: "Format & Encoding", default: undefined },
  { name: "twoPass", flags: "--two-pass", description: "Use two-pass encoding for streamed video", type: "boolean", group: "Format & Encoding", default: undefined },
  { name: "encoderPreset", flags: "--encoder-preset <preset>", description: `FFmpeg encoder preset: ${ENCODER_PRESETS.join(", ")}`, type: "enum", choices: ENCODER_PRESETS, group: "Format & Encoding", hidden: true, default: undefined },
  { name: "gifQuality", flags: "--gif-quality <n>", description: "GIF palette quality (1-8)", type: "number", bounds: { min: 1, max: 8 }, group: "Format & Encoding", default: undefined },
  { name: "gifDither", flags: "--gif-dither <mode>", description: `GIF dithering mode: ${GIF_DITHER_MODES.join(", ")}`, type: "enum", choices: GIF_DITHER_MODES, group: "Format & Encoding", default: undefined },
  { name: "gifMaxFrames", flags: "--gif-max-frames <n>", description: "Maximum frames for GIF output", type: "number", bounds: { min: 1 }, group: "Format & Encoding", default: undefined },
  { name: "maxPages", flags: "--max-pages <n>", description: "Maximum pages for multi-page PDF output", type: "number", bounds: { min: 1, max: 10000 }, group: "Format & Encoding", default: undefined },
  { name: "listPresets", flags: "--list", description: "List supported output formats and platform presets", type: "boolean", group: "Format & Encoding", default: false },

  { name: "concurrency", flags: "--concurrency <n|auto>", description: "Worker thread concurrency", type: "string", group: "Execution & Cache", default: undefined },
  { name: "chunkSize", flags: "--chunk-size <n>", description: "Frames per worker chunk", type: "number", bounds: { min: 1, max: 10000 }, group: "Execution & Cache", default: undefined },
  { name: "hardwareAcceleration", flags: "--hardware-acceleration <backend>", description: "Encoder backend: auto, nvenc, videotoolbox, qsv, vaapi, amf, off", type: "enum", choices: HARDWARE_ACCELERATION, group: "Execution & Cache", default: undefined },
  { name: "memoryBudget", flags: "--memory-budget <size>", description: "Render memory budget (e.g. 512MB, 2GB)", type: "string", group: "Execution & Cache", default: undefined },
  { name: "noCache", flags: "--no-cache", description: "Disable frame cache read/write", type: "boolean", group: "Execution & Cache", default: false },
  { name: "fresh", flags: "--fresh", description: "Ignore existing cache and checkpoints", type: "boolean", group: "Execution & Cache", default: false },
  { name: "resume", flags: "--resume", description: "Resume an interrupted render from checkpoint", type: "boolean", group: "Execution & Cache", default: false },
  { name: "overwrite", flags: "--overwrite", description: "Overwrite existing output file", type: "boolean", group: "Execution & Cache", default: undefined },
  { name: "seed", flags: "--seed <number>", description: "Deterministic seed", type: "number", bounds: { min: 0 }, group: "Execution & Cache", default: undefined },
  { name: "deterministic", flags: "--deterministic", description: "Force software encoding/3D, bundled fonts, and cached TTS for cross-OS determinism", type: "boolean", group: "Execution & Cache", default: false },
  { name: "strict", flags: "--strict", description: "Fail when text glyphs fall back or warnings occur", type: "boolean", group: "Execution & Cache", default: undefined },
  { name: "allowInvalid", flags: "--allow-invalid", description: "Proceed despite timeline validation errors", type: "boolean", group: "Execution & Cache", default: false },
  { name: "dryRun", flags: "--dry-run", description: "Print render plan without rendering", type: "boolean", group: "Execution & Cache", default: false },
  { name: "explain", flags: "--explain", description: "Print resolved parameters and their origins without rendering", type: "boolean", group: "Execution & Cache", default: false },
  { name: "profile", flags: "--profile", description: "Collect and report per-target timing and performance breakdown", type: "boolean", group: "Execution & Cache", default: false },

  { name: "withAudio", flags: "--with-audio", description: "Include audio stream even when mix is silent", type: "boolean", group: "Audio & Color", default: false },
  { name: "audioCodec", flags: "--audio-codec <codec>", description: `Audio mux codec: ${ALL_AUDIO_CODECS.join(", ")}`, type: "enum", choices: ALL_AUDIO_CODECS, group: "Audio & Color", default: undefined },
  { name: "audioBitrate", flags: "--audio-bitrate <kbps>", description: "Audio bitrate in kbps", type: "number", bounds: { min: 8, max: 1024 }, group: "Audio & Color", default: undefined },
  { name: "colorManagement", flags: "--color-management <space>", description: `Color pipeline space: ${COLOR_SPACES.join(", ")}`, type: "enum", choices: COLOR_SPACES, group: "Audio & Color", default: undefined },
  { name: "lut", flags: "--lut <path>", description: "Path to a .cube LUT file for color grading", type: "path", group: "Audio & Color", default: undefined },
  { name: "noEffects", flags: "--no-effects", description: "Disable all post-processing effects", type: "boolean", group: "Audio & Color", default: undefined, conflicts: ["effects"] },
  { name: "effects", flags: "--effects <names>", description: "Comma-separated list of effects to apply", type: "string", group: "Audio & Color", default: undefined, conflicts: ["noEffects"] },
];

export const STILL_OPTIONS: readonly CommandOptionSpec[] = [
  ...TARGET_SELECTOR_OPTIONS,
  { name: "frame", flags: "-f, --frame <number>", description: "Frame number", type: "number", bounds: { min: 0 }, group: "Target", default: undefined, conflicts: ["time"] },
  { name: "time", flags: "--time <time>", description: "Time (00:00:01.000)", type: "string", group: "Target", default: undefined, conflicts: ["frame"] },
  { name: "out", flags: "-o, --out <path>", description: "Output file path", type: "path", group: "Target", default: undefined },

  { name: "format", flags: "--format <format>", description: `Output format: ${STILL_FORMATS.join(", ")}`, type: "enum", choices: STILL_FORMATS, group: "Format & Encoding", default: undefined },
  { name: "resolution", flags: "--resolution <WxH>", description: "Resolution override (e.g. 1920x1080)", type: "string", group: "Format & Encoding", default: undefined },
  { name: "width", flags: "--width <number>", description: "Output width in pixels", type: "number", bounds: { min: 1 }, group: "Format & Encoding", default: undefined },
  { name: "height", flags: "--height <number>", description: "Output height in pixels", type: "number", bounds: { min: 1 }, group: "Format & Encoding", default: undefined },
  { name: "transparent", flags: "--transparent", description: "Preserve transparent background (alpha)", type: "boolean", group: "Format & Encoding", default: false },
  { name: "quality", flags: "-q, --quality <n>", description: "Image compression quality (1-100)", type: "number", bounds: { min: 1, max: 100 }, group: "Format & Encoding", default: undefined },
  { name: "overwrite", flags: "--overwrite", description: "Overwrite existing output file", type: "boolean", group: "Execution & Cache", default: false },

  { name: "seed", flags: "--seed <number>", description: "Deterministic seed", type: "number", bounds: { min: 0 }, group: "Execution & Cache", default: undefined },
  { name: "dryRun", flags: "--dry-run", description: "Print render plan without rendering", type: "boolean", group: "Execution & Cache", default: false },
  { name: "explain", flags: "--explain", description: "Print resolved parameters and their origins without rendering", type: "boolean", group: "Execution & Cache", default: false },
  { name: "profile", flags: "--profile", description: "Collect and report per-target timing and performance breakdown", type: "boolean", group: "Execution & Cache", default: false },
];

export const EXPORT_TARGETS = ["glb", "gltf", "obj", "svg", "pdf", "wav", "mp3", "flac", "html", "json"] as const;

export const EXPORT_OPTIONS: readonly CommandOptionSpec[] = [
  { name: "target", flags: "--target <format>", description: `Export target: ${EXPORT_TARGETS.join(", ")}`, type: "enum", choices: EXPORT_TARGETS, group: "Target", default: undefined },
  ...TARGET_SELECTOR_OPTIONS,
  { name: "out", flags: "-o, --out <path>", description: "Output file or directory path", type: "path", group: "Target", default: undefined },

  { name: "embedAssets", flags: "--embed-assets", description: "Embed referenced assets inline where supported", type: "boolean", group: "Format & Encoding", default: false },
  { name: "optimize", flags: "--optimize", description: "Optimize exported vector, mesh, or bundle output", type: "boolean", group: "Format & Encoding", default: false },
  { name: "pages", flags: "--pages <range>", description: "Page or frame selection for multi-page export", type: "string", group: "Format & Encoding", default: undefined },
  { name: "maxPages", flags: "--max-pages <n>", description: "Maximum pages for multi-page PDF output", type: "number", bounds: { min: 1, max: 10000 }, group: "Format & Encoding", default: undefined },
  { name: "dpi", flags: "--dpi <number>", description: "Target DPI for hybrid vector/raster export", type: "number", bounds: { min: 36, max: 2400 }, group: "Format & Encoding", default: undefined },

  { name: "overwrite", flags: "--overwrite", description: "Overwrite existing export output", type: "boolean", group: "Execution & Cache", default: false },
  { name: "dryRun", flags: "--dry-run", description: "Print export plan without writing files", type: "boolean", group: "Execution & Cache", default: false },
  { name: "explain", flags: "--explain", description: "Explain resolved export parameters without writing", type: "boolean", group: "Execution & Cache", default: false },
];
