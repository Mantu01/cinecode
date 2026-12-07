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
| `cinecode still` | Render a single frame to PNG, JPEG, or WebP | `cinecode still --config ./cinecode.config.ts --frame 0` |
| `cinecode dev` | Start development server with Granular HMR (or `--preview`) | `cinecode dev --preview` |
| `cinecode init` | Scaffold a new Cinecode project (`--ts` / `--js`) | `cinecode init my-film --ts` |
| `cinecode validate` | Validate config, compositions, media, and fonts | `cinecode validate --config ./cinecode.config.ts` |
| `cinecode doctor` | Inspect environment and project health | `cinecode doctor --fix` |
| `cinecode clean` | Delete render cache and intermediate chunks | `cinecode clean --cache` |
| `cinecode inspect` | Print resolved timeline tracks and clips | `cinecode inspect --config ./cinecode.config.ts` |

For all 14 canonical commands and detailed flag options, see the [CLI Command Reference](docs/command-reference.md).

## Documentation

- [Documentation Hub](docs/README.md) — Complete documentation directory, quick-reference tables, and agent navigation.
- [CLI Command Reference](docs/command-reference.md) — Exhaustive reference of all 14 commands, flags, and exit codes.
- [Machine Output Envelope](docs/machine-output.md) — Single-document JSON envelope (`schemaVersion: 1`) and exit code mapping (`0`, `1`, `2`, `3`, `4`, `78`, `130`).
- [Error Code Catalog](docs/error-codes.md) — Actionable `CCxxxx` error codes, exit codes, and fix hints.
- [Architecture Rules & Contracts](docs/rules.md) — Single source of truth for filesystem shape, four roots, determinism, and CLI/preview contracts.
- [Configuration Reference](docs/config-reference.md) — Field-by-field reference for `cinecode.config.ts` and `main.ts`.
- [Support Matrix & Limits](docs/support-matrix.md) — Supported Node versions, OS platforms, video/audio formats, and limitations.
- [Architecture & Invariants](docs/architecture.md) — Design contracts, precedence order, zero-copy pipeline, and determinism.
- [Output Formats](docs/output-formats.md) — Specifications for MP4, WebM, ProRes, APNG, GIF, and PDF output.
- [Performance Benchmarks](docs/performance.md) — Shipped size baselines, frame transport timings, and decode benchmarks.
- [Performance Dashboard](docs/performance-dashboard.md) — Inline SVG wall-time and RSS budget charts.
- [Example Gallery](docs/gallery.md) — Reference TypeScript, AIR, audio, and plugin examples.
- [Cross-Platform Certification](docs/certification.md) — OS/arch/Node matrix and golden SSIM contract.
- [Support Policy](docs/support-policy.md) — Supported Node versions, SemVer, and bug/security reporting.
- [Contributing](CONTRIBUTING.md) — Local setup, verification gates, and PR checklist.
- [Migration Guide](docs/migration.md) — Upgrading from Schema v1 to Schema v2.

## License

MIT
