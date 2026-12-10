---
id: guides-media-and-audio
title: "Media & Audio Mixing"
description: Referencing read-only media assets, audio ducking, loudness normalization, and sound synthesis.
kind: guide
contract:
  type: guide
  target: media-and-audio
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1000
related:
  - architecture/four-roots-and-isolation.md
  - reference/cli/media.md
  - reference/config/audio-plugins-media.md
---

# Media & Audio Mixing

All external media assets (video, images, audio, fonts, `.cube` LUTs, and `.glb`/`.gltf`/`.obj` 3D models) live inside `mediaDir` (`./media`) and are treated as strictly read-only inputs.

## Referencing Project Media

1. Place assets inside `./media/`.
2. Run `cinecode validate` to generate typed ambient declarations in `.cinecode/types/media.d.ts`.
3. Import `media` from `"cinecode:media"` or pass relative paths inside `mediaDir` to `image`, `clip`, or `audio`.

```ts
import { audio, compose, solid, track } from "cinecode";

export default compose(
  {
    name: "soundstage",
    size: "1080p",
    fps: 30,
    duration: "6s",
    audio: { sampleRate: 48000, channels: 2, normalize: { targetLufs: -14, truePeak: -1 } },
  },
  [
    track("backdrop", [solid("#111827").for("6s")]),
    track("score", [
      audio("music.wav", {
        volume: 0.85,
        fadeIn: "0.5s",
        fadeOut: "1s",
        duck: { source: "voice", by: 9, threshold: -24, attackMs: 25, releaseMs: 250 },
      }).for("6s"),
    ]),
  ],
);
```

## Audio Pipeline Contracts

- **Sample Rates & Channels:** Supports `22050`, `44100`, `48000` (default), and `96000` Hz in mono (`1`), stereo (`2`), or 5.1 (`6`).
- **Loudness Targets:** Configure `audio.loudness` as `"web"` (`-14` LUFS), `"broadcast"` (`-23` LUFS), or `{ targetLufs, maxTruePeakDb }`.
- **Standalone Audio Export:** Render uncompressed `.wav`, `.mp3`, or lossless `.flac` mixes directly via `cinecode export --target wav` or `--format flac`.
- **Remote Media Opt-In:** Cloud assets declared under `cloudMedia` never download implicitly; run `cinecode media download --confirm` with expected SHA-256 verification.
