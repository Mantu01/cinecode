---
id: guides-upgrading-v1-to-v2
title: Upgrading Config v1 to v2
description: Migrating schemaVersion 1 configuration files to schemaVersion 2 atomically.
kind: guide
contract:
  type: guide
  target: v1-to-v2
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1000
related:
  - reference/cli/upgrade.md
  - reference/config/index.md
  - messages/cc1004.md
---

# Upgrading Config `v1` to `v2`

Cinecode uses `schemaVersion: 2` to separate project directories (`project`), canvas geometry (`video`), rendering (`render`), audio (`audio`), and dev server (`dev`) blocks cleanly.

## Automated Migration Command

Preview pending changes offline before modifying disk files:

```bash
cinecode upgrade --dry-run --json
cinecode upgrade --write
```

Running `cinecode upgrade --write` performs an atomic rewrite of `cinecode.config.ts` / `cinecode.json` and updates the managed `AGENTS.md` bootloader block (unless `agentRules: false` is set).

## Key Structural Changes (`v1` -> `v2`)

| Legacy `v1` Key | Canonical `v2` Location |
| --- | --- |
| `entry`, `sourceDir`, `mediaDir`, `outputDir`, `cacheDir` | `project.{entry,sourceDir,mediaDir,outputDir,cacheDir}` |
| `width`, `height`, `fps`, `duration`, `background` | `video.{width,height,fps,defaultDuration,background}` |
| `render.background` | `video.background` |
| `render.quality: "high"` | `render.quality: "final"` |
| `video.aspectRatio`, `render.av1Encoder`, `telemetry` | Removed (`CC1002` if present) |

```ts
import { defineConfig } from "cinecode";

export default defineConfig({
  schemaVersion: 2,
  project: { entry: "./main.ts", sourceDir: "./src", mediaDir: "./media" },
  video: { width: 1920, height: 1080, fps: 30, background: "#000000" },
  render: { format: "mp4", quality: "final", codec: "h264" },
});
```
