# Changelog

All notable changes to `cinecode` are documented in this file.

## [1.1.0] - 2026-12-21

### Breaking
- Removed built-in bundled fonts (`assets/fonts`) and `Cinecode Sans`/`Cinecode Mono` aliases; register project fonts explicitly in `cinecode.config.ts` or under `media/fonts/`.
- Removed hardcoded social platform presets (`render.platformPreset`, `--preset`, `video-presets.ts`); specify resolution, fps, format, codec, and CRF explicitly.
- Renamed verbose exports to short camelCase (`hasMotionBlur`, `limitTruePeak`, `missingEnvVars`, `drawVectorText`, `assertDeterministic`, `shardCacheStats`, `quantizedFrame`, `readPluginPkg`, `inProcessFrames`, `disableLocalDecode`, `renderTracks`, `validateZod`, `containerWarning`, `centerGain`).
- Split `STILL_FORMATS` (`png`, `jpg`, `webp`, `avif`) from `FRAME_FORMATS` (adds `svg`, `pdf`).

### Added
- Standalone `cinecode/theme` and `cinecode/color` subpaths with OKLCH gamut mapping, WCAG contrast validation, `resolveTheme` strict mode, `componentDefaults` cascade slot, enum/shading/material validation, and `mergeMissing` support for `looks.*`.
- `cinecode theme <list|show|diff|check>` CLI command (20 canonical commands total).
- Canvas clip rational timing (`fpsNum`, `fpsDen`, `frameIndex`), `CC3105` clip location metadata, and audio DSP utilities (`timeStretch`, `pitchShift`, `resampleSinc`, `scheduleEvents`, `declick`, `CC3106`).
- Preview HMR fixes: forwards `componentRegistry`/`rootDir`/`mediaDir`, guards WS upgrade exceptions, preserves active typecheck overlay, aborts prior `requestSeq`, aligns NLE ruler/track zoom, adds library filter input, fixes `Copy PNG`, and closes `AudioContext` on dispose.

### Fixed
- Unified `audio/effects` onto `fromDb`, `applyPan`, `applyFade`, and FFT `reverbEffect`; fixed saturation `drive === 0` NaN and `composite/engine.ts` luminance weights.
- Replaced bare catch in Windows TTS script and raw stderr writes in `chapters.ts`; added strict range parsing in `export-media.ts`; made `writeFrames`/`writeSpriteSheet` atomic.
- Eliminated duplicate `muxer` field in `OUTPUT_PLANS`; added `glb`/`gltf`/`obj` entries and accurate producers in `media/formats.ts`.
- Synced `docs/`, `README.md`, `CHANGELOG.md`, `create-cinecode` theme template and verification.

All notable changes to this project will be documented in this file.

## [1.0.0] - 2026-11-19

### Added

- **Renderer Engine:** Deterministic worker-pool frame rendering with chunked scheduling, checkpoint resume, and bit-for-bit reproducible output.
- **Keyframe Engine:** Property interpolation for visual clips (`opacity`, `transform.x`, `transform.y`, `scale`, `width`, `letterSpacing`) with easing curves and spring physics.
- **Audio Pipeline:** Fixed 4096-frame chunk mixer with lookahead peak limiter (-0.05 dBFS), automated gain, fades, spatial panning, and sidechain ducking.
- **Output Muxing:** Single output-plan driving MP4, WebM, ProRes, MKV, AVI, animated GIF, APNG, PNG sequences, and multi-page PDF with verified alpha decode.
- **Shared Video Decode:** Host-level decode service with contiguous range coalescing and memory/disk caching, eliminating duplicate worker ffmpeg spawns.
- **Config & Manifest Contract:** Two-tier schema architecture (Zod authoring and normalized schema) with four distinct roots (`sourceDir`, `mediaDir`, `outputDir`, `cacheDir`).
- **Safe Migration:** Token-based AST config migration with `--dry-run` and backup support.
- **Plugin Sandbox:** Inert-by-default capability-based security model with explicit grants (`fs:read`, `fs:write`, `child_process`).
- **CLI Suite:** 30 canonical local-only commands including `render`, `still`, `dev`, `preview`, `generate`, `validate`, `doctor`, `health`, `inspect`, and `benchmark`.
- **Machine Output:** Structured single-document JSON envelope (`--json`) with execution status, timings, degradations, and artifacts for CI automation.
- **Canonical Scaffolder:** `create-cinecode` generator producing TypeScript and JavaScript projects with 1:1 parity from canonical templates.

### Removed

- **Network Telemetry & Uptime Probes:** Excised all background telemetry collectors and remote HTTP uptime checks.
- **Remote Marketplace Client:** Removed remote package repository client and external plugin tarball downloads.
- **Cloud Publishing:** Excised AWS S3 and Google Cloud Storage publishing integrations from the default package; local atomic publishing retained.
- **Remote Speech / Cloud TTS:** Removed external cloud text-to-speech services; local offline `system` speech synthesis retained.
- **Interactive Web Editor:** Retired the legacy interactive canvas editor; unified around read-only camera preview with WebSocket controls.
- **Inert Config Options:** Removed unused keys (`project.name`, `video.title`, `render.background`, `telemetry`, `logLevel`) with descriptive error hints.
