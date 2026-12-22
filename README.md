# Cinecode

Code-first media generation framework for developers and creators. Author animations, motion graphics, video timelines, and procedural audio directly in TypeScript or JavaScript, then render master videos with a deterministic pipeline.

## Runtime & Authoring Contract

- **Node.js Requirement:** Node `>=22.18.0` (tested on Node 22 LTS and Node 24). Older runtimes exit with exit code `78` (`CC7001`, `CINECODE_RUNTIME_UNSUPPORTED`).
- **Module Architecture:** Native ESM only (`"type": "module"`).
- **Privacy:** No telemetry; no data leaves your machine except the two explicit network actions (`upgrade --confirm` and `media download --confirm` / `--allow-network`).
- **TypeScript Contract:** Native type stripping. Erasable TypeScript syntax is accepted (type annotations, interfaces, type aliases). Non-erasable syntax (enums, namespaces) is not supported. Use explicit file extensions (`.ts` / `.js`) in relative imports.

## Quickstart

Scaffold a clean project with the interactive questionnaire or CLI flags:

```bash
# Using npm
npm create cinecode my-film

# Or with pnpm
pnpm create cinecode my-film --ts
```

Navigate to the project and run the dev server or render a master:

```bash
cd my-film
npm run dev      # Start dev server with Granular HMR
npm run render   # Render all timelines to output/videos/
```

## The Four Project Roots

Every project configuration defines four non-overlapping roots:

```
my-film/
├── cinecode.config.ts  # Project settings and video quality
├── main.ts             # Central manifest registering assets & timelines
├── src/                # [sourceDir] Authored scene and timeline source code
├── media/              # [mediaDir] Source assets (images, audio, fonts, video)
├── output/             # [outputDir] Rendered video, audio, images, scenes
└── .cinecode/cache/    # [cacheDir] Intermediate chunk cache & checkpoints
```

## Configuration & Manifest Contract

### `cinecode.config.ts`

Controls global project settings and output quality. The renderer never silently downgrades output:

```typescript
import { defineConfig } from "cinecode";

export default defineConfig({
  schemaVersion: 2,
  project: {
    entry: "./main.ts",
    sourceDir: "./src",
    mediaDir: "./media",
    outputDir: "./output",
    cacheDir: ".cinecode/cache",
  },
  video: {
    width: 1920,
    height: 1080,
    fps: 30,
    background: "#0a0a0a",
  },
  render: {
    format: "mp4",
    quality: "final",
    codec: "h264",
    preset: "slow",
    concurrency: "auto",
  },
  audio: {
    sampleRate: 48000,
    channels: 2,
  },
});
```

### `main.ts`

Single-file AIR entry using `compose(...)` (zero config required), or a multi-file manifest project when paired with `cinecode.config.ts`:

```typescript
import { compose, solid, text } from "cinecode";

export default compose(
  { name: "intro", size: "1080p", fps: 30, duration: "6s" },
  [
    solid("#0a0a0a").for("6s"),
    text("CINECODE", { fontSize: 96, color: "#f5f0e8", anchor: "center" }).for("6s"),
  ],
);
```

## Fast Authoring Model

**Animate properties, do not emit a clip per frame.**

Instead of creating hundreds of clips in loops, define persistent visual clips with `keyframes`. A single text or shape clip can span the entire scene while animating opacity, position, scale, or letter spacing smoothly on the fly. This reduces composition JSON data by over 99% and significantly accelerates rendering.

```typescript
import { compose, track, text, shape } from "cinecode";

export default compose({ name: "intro", size: "1080p", fps: 30, duration: "6s" }, [
  track("background", [
    shape("rectangle", {
      width: 1920,
      height: 1080,
      fill: "#0a0a0a",
      opacity: 0,
      keyframes: { opacity: [[0, 0], [0.8, 1, "easeOutCubic"]] },
    }).for("6s"),
  ]),
  track("title", [
    text("CINECODE", {
      fontSize: 96,
      color: "#f5f0e8",
      opacity: 0,
      transform: { x: 480, y: 440 },
      keyframes: {
        opacity: [[0, 0], [0.5, 1, "easeOutCubic"]],
        "transform.y": [[0, 480], [0.8, 440, "easeOutExpo"]],
      },
    }).at("0.5s").for("5.5s"),
  ]),
]);
```

## Commands

| Command | Purpose | Example |
| --- | --- | --- |
| `cinecode render` | Render timelines or compositions to video | `cinecode render --config ./cinecode.config.ts` |
| `cinecode still` | Render a single frame to PNG, JPEG, WebP, AVIF, SVG, or PDF | `cinecode still --config ./cinecode.config.ts --frame 0` |
| `cinecode export` | Export SVG, PDF, WAV, MP3, FLAC, HTML, GLB, GLTF, OBJ, or JSON | `cinecode export --target svg` |
| `cinecode theme` | List, inspect, diff, or validate `cinecode.theme.ts` | `cinecode theme check` |
| `cinecode dev` | Start development server with Granular HMR (or `--preview`) | `cinecode dev --preview` |
| `cinecode preview` | Start strictly read-only live preview server (0 project writes) | `cinecode preview --config ./cinecode.config.ts` |
| `cinecode init` | Scaffold a new Cinecode project (`--ts` / `--js`) | `cinecode init my-film --ts` |
| `cinecode plugin` | List, inspect, scaffold, or verify project plugins | `cinecode plugin list` |
| `cinecode media` | Inspect or download configured project media | `cinecode media list` |
| `cinecode validate` | Validate config, compositions, theme, media, and fonts | `cinecode validate --config ./cinecode.config.ts` |
| `cinecode inspect` | Print resolved timeline tracks and clips | `cinecode inspect --config ./cinecode.config.ts` |
| `cinecode compare` | Diff two rendered frames or artifacts | `cinecode compare a.png b.png` |
| `cinecode test` | Run deterministic golden frame & snapshot checks | `cinecode test --update-snapshots` |
| `cinecode doctor` | Inspect environment and project health | `cinecode doctor --fix` |
| `cinecode clean` | Delete render cache and intermediate chunks | `cinecode clean --cache` |
| `cinecode upgrade` | Migrate legacy v1 config to v2 (hidden) | `cinecode upgrade --dry-run` |
| `cinecode schema` | Print draft-07 JSON Schema for config or AIR | `cinecode schema config` |
| `cinecode explain` | Look up offline docs or `CCxxxx` error hints | `cinecode explain CC3011` |
| `cinecode completion` | Output shell completion script | `cinecode completion bash` |
| `cinecode license` | Print package and dependency license notices | `cinecode license` |

For all 20 canonical commands and detailed flag options, see the [CLI Command Reference](docs/reference/cli/index.md).

## Documentation

- [Documentation Index](docs/index.md) — Progressive 3-hop documentation router and overview.
- [LLM Catalog](docs/llms.txt) — Concise semantic catalog for AI agents (`cinecode explain <topic|CCxxxx>`).
- [Getting Started](docs/getting-started.md) — Runtime prerequisites, Four Roots isolation, project vs file mode, and verify loop.
- [Authoring Guide](docs/authoring.md) — Declarative `compose()`, tracks, containers, clip builders, keyframes, and `cinecode:media`.
- [Animation & 3D Guide](docs/animation-and-3d.md) — Native 3-angle `views` & `cameraAngles`, 3D transforms, `model3d`/`multiCamera`, bones/IK, cel, and lip-sync.
- [Audio, Effects & Plugins](docs/audio-and-effects.md) — Audio buses, EQ/ducking/LUFS, TTS, 35 effects, 14 transitions, and plugins.
- [Architecture & Formats](docs/architecture.md) — Isolation, precedence, 20 `OUTPUT_PLANS`, zero built-in policy, and upgrade notes.
- [API Reference](docs/reference/api.md) — Every package export subpath and core TypeScript symbols.
- [CLI Command Reference](docs/reference/cli/index.md) — All 20 commands, global flags, exit codes, and `--json` envelopes.
- [Configuration Reference](docs/config-reference.md) — Authoritative `cinecode.config.ts` schema and defaults.
- [Configuration Inventory](docs/config-inventory.md) — Maps authoring config keys to source consumers and removed keys.
- [Manifest & AIR Reference](docs/manifest-reference.md) — Multi-file `defineMain` manifest rules and AIR v1 timing contract.
- [Error Code Catalog](docs/messages/index.md) — All registered `CCxxxx` error codes and fix hints (`cinecode explain <CCxxxx>`).

## License

MIT
