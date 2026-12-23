# Manifest & AIR Schema Reference

Single-file projects export `compose(...)` from `main.ts`; multi-file projects export `defineMain({ ... })` referencing files under `src/`. Print the live Draft-07 schema anytime via `cinecode schema air`.

## Manifest Fields (`defineMain`)

| Field | Key Properties | Rules |
| --- | --- | --- |
| `images[]` | `id`, `file`, `name`, `width`, `height`, `format` (`png`/`jpg`/`webp`/`avif`), `quality`, `scaleFactor`, `background`, `seed` | Standalone raster/vector stills |
| `audio[]` | `id`, `file` or `src`, `sampleRate` (`22050`/`44100`/`48000`/`96000`), `channels` (`1`/`2`/`6`), `gain` (`0`–`4`), `duration` | Referenced by `audioRef[]`; starts at `0`, spans timeline duration |
| `scenes[]` | `id`, `file`, `duration`, `truncate`, `width`, `height`, `fps`, `background`, `characterRefs`, `motionRefs` | Visual scene compositions under `src/` |
| `timelines[]` | `id`, `file` or `sceneRefs`, `audioRef`, `duration`, `truncate`, `width`, `height`, `fps`, `background`, `format`, `codec`, `quality` | Either `file` or `sceneRefs`, never both (`CC3010`) |
| `characters[]` | `id`, `file`, `componentId`, `rigRoot`, `mouthVisemes`, `motionRefs` | Links rigged components & lip-sync visemes |
| `motions[]` | `id`, `preset`, `duration`, `easing`, `keyframes`, `transform` | Named motion definitions reusable across scenes |

## Duration & Sequencing Contracts

- **No Silent Truncation:** Content longer than declared `duration` by >1 frame fails with `CC1010` unless `truncate: true` is set.
- **`sceneRefs` Playback:** Scenes concatenate strictly in array order with no implicit overlap or implicit transition.
- **Audio Placement:** Missing `audio[].src` fails validation before decoding (`CC2001`). Out-of-range gain (`<0` or `>4`) fails schema validation.

## Time Grammar & Keyframes

- Accepted time strings: `HH:MM:SS:FF`, `HH:MM:SS`, `MM:SS`, `12.5s`, `250ms`, `30f`, `frames(30)`, or non-negative numbers (seconds). Negative values fail `CC1301`/`CC1012`.
- Keyframe times are clip-relative ascending times (`CC3004` if unsorted). When both `duration` and `end` are set on a clip, `duration` wins.
- Preview quality (`--preview` or `quality: "preview"`) writes deterministic `<name>.preview.<ext>` paths.
