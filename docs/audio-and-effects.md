# Audio, Effects & Plugins

## Audio Engine & Mixing (`cinecode/audio`)

- **Hierarchical Buses & Track Routing:** Route tracks via `busId` through nested buses (`gain`, `pan`, `mute`, `solo`, `effects: Eq/Compressor`) processed deterministically across any block size (`streamMixer`, `mixTracks`).
- **Deterministic Processing & Loudness:** Constant-power pan (mono->stereo) and unity center-pan (stereo->stereo), K-weighted ITU-R BS.1770 LUFS metering (`measureLufs`, `loudness: "web" | "broadcast" | { targetLufs, maxTruePeakDb }`), block lookahead true-peak limiter, sidechain ducking (`duck`), and TPDF 16-bit PCM dithering (`audio.dither`).
- **DSP & Event Utilities:** Band-limited windowed-sinc resampling (`resampleSinc`), pitch-preserving WSOLA time-stretch (`timeStretch`), independent pitch shift (`pitchShift`), sample-accurate event markers/mixing (`scheduleEvents`, `placeEvent`), seeded round-robin/jitter (`audioVariation`), zero-crossing loop helpers (`findZeroCrossing`, `createLoopPoints`), and impulse `declick`.
- **Synthesis & Speech:** Procedural oscillators/filters/ADSR envelopes/LFOs/reverb IRs (`renderSound`, `reverbIr`), MIDI parsing, offline/system TTS (`tts`, `synthesizeTts`, cached under `<cacheDir>/tts`), and audio-reactive frequency extraction (`visualizer`).

## Built-In Effect & Transition Registry (`cinecode/effects`)

Core includes 35 raster/shader effects and 14 frame transitions resolved identically across main threads and render workers (zero-allocation warm buffer pools):

- **Color & Optics:** `bloom`, `brightness`, `contrast`, `saturation`, `hue-rotate`, `invert`, `threshold`, `posterize`, `color-grading`, `rgb-curves`, `lut` (1D & 3D `.cube`), `chroma-key`, `vignette`, `depth-of-field`, `chromatic-aberration`, `anamorphic-flare`, `light-leak`, `neon-glow`, `ken-burns`, `overlay`.
- **Blur & Texture/Film:** `blur`, `box-blur`, `gaussian-blur`, `directional-blur`, `radial-blur`, `denoise`, `sharpen`, `noise`, `glitch`, `bulge`, `outline`, `camera-shake`, `film-border`, `film-grain`, `film-scratch`.
- **Transitions:** `crossfade`, `dissolve`, `fade`, `fade-white`, `wipe`, `wipe-diagonal`, `wipe-curve`, `push`, `slide`, `iris`, `iris-open`, `iris-close`, `zoom`, `spin`.

```ts
import { compose, solid } from "cinecode";

export default compose({ name: "graded", size: "720p", fps: 30, duration: "2s" }, [
  solid("#1d4ed8").effect("vignette", { intensity: 0.4 }).effect("film-grain", { amount: 0.08 }).for("2s"),
]);
```

## Project-Scoped Plugins (`cinecode/plugin`)

Scaffold or author custom effects, transitions, audio processors, and CLI commands inside your project:

```bash
cinecode plugin scaffold tint --type effect
```

Plugins load per project inside `PluginRegistry`, honoring `plugins`, `pluginAllowlist`, `pluginPrecedence`, and `autoDiscoverPlugins` in `cinecode.config.ts`. Lifecycle hooks (`beforeRender`, `beforeFrame`, `afterFrame`, `afterMix`, `beforeEncode`, `afterRender`, `onProgress`, `onWarning`, `onError`) run within project boundaries and fail cleanly with `CC8001`–`CC8006` when invalid.
