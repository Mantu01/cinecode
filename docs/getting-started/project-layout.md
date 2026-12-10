---
id: getting-started-project-layout
title: Project Layout
description: Single-file compose entries, multi-file manifests, and the Four Roots contract.
kind: guide
contract:
  type: guide
  target: project-layout
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1000
related:
  - architecture/four-roots-and-isolation.md
  - reference/schemas/manifest-reference.md
  - reference/config/index.md
---

# Project Layout

Cinecode supports both zero-config single-file compositions (`main.ts`) and structured multi-file manifests (`cinecode.config.ts` + `main.ts` + `src/`). Every project isolates source, media, outputs, and caches into four non-overlapping roots.

## Standard Directory Tree

```text
my-film/
├── cinecode.config.ts   # Optional global settings, quality, and Four Roots
├── main.ts              # Entrypoint exporting compose(...) or defineMain(...)
├── src/                 # [sourceDir] Reusable scenes, timelines, and components
├── media/               # [mediaDir] Read-only video, audio, image, 3D, LUT, and font files
├── output/              # [outputDir] Rendered videos, stills, SVG, PDF, 3D, and audio exports
├── .cinecode/cache/     # [cacheDir] Chunk cache, probe cache, spools, and checkpoints
└── AGENTS.md            # Managed 3-hop documentation bootloader
```

## Single-File vs Multi-File Entries

1. **Single-File Mode (`compose`):** Export a single `compose(...)` document from `main.ts`. Run `cinecode render --file main.ts` or `cinecode dev` without creating `cinecode.config.ts`.
2. **Multi-File Manifest Mode (`defineMain`):** Register named `scenes`, `timelines`, `images`, and `audio` assets in `main.ts` pointing to modules inside `src/`, then select targets with `--timeline <id>`, `--scene <id>`, or `--all`.

```ts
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
  video: { width: 1920, height: 1080, fps: 30, background: "#09090b" },
  render: { format: "mp4", codec: "h264", quality: "final" },
});
```

## Discovery Rules

When `--root` or `--config` is omitted, Cinecode searches upward from the current working directory for a config file and stops at the nearest `package.json` or `.git` marker. Parent projects above a marker are never searched or leaked.
