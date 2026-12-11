---
id: getting-started-verify-loop
title: "Authoring & Verification Loop"
description: Fast edit-validate-preview-diff workflow using Cinecode CLI and machine JSON output.
kind: guide
contract:
  type: guide
  target: verify-loop
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1000
related:
  - reference/cli/validate.md
  - reference/cli/still.md
  - reference/cli/compare.md
  - reference/cli/explain.md
---

# Authoring & Verification Loop

Whether authoring manually or via an AI coding agent, run this deterministic loop before committing or rendering long videos. Every step runs offline and exits cleanly with structured diagnostics.

## 1. Validate Config, Manifest, Media, and Fonts

Run `validate` with `--json` to catch schema mismatches, overlapping clips, non-deterministic APIs, missing media files, or missing font glyphs before any frame renders:

```bash
cinecode validate --json
```

If validation fails, read `error.code` and `error.fixHint` from the JSON envelope and run `cinecode explain <CCxxxx> --verbose` for exact remediation steps.

## 2. Inspect Resolved Timeline and Resource Plan

Preview resolved dimensions, frame counts, clip intervals, and effective parameter origins (`CLI` -> `Config` -> `Selection` -> `Preset` -> `Defaults`) without launching FFmpeg:

```bash
cinecode inspect --json
cinecode render --explain --json
```

## 3. Render Deterministic Keyframe Stills

Rendering a full video is unnecessary while iterating on layout, typography, or shaders. Render individual frames at key timestamps into `output/`:

```bash
cinecode still --file main.ts --frame 0 --out output/frame-0.png
cinecode still --file main.ts --time 2.5s --format webp --out output/mid.webp
```

## 4. Launch Interactive Studio or Read-Only Preview

Run `cinecode dev` for transitive ESM HMR, two-pass progressive preview, NLE timeline scrubbing, and export triggers, or `cinecode preview` for a strictly read-only viewer (`0` project disk writes):

```bash
cinecode dev --port 3000
cinecode preview --port 3001
```

## 5. Golden Snapshots & Pixel-Diff Regression Checks

Lock deterministic frame checksums and pixel tolerances with `cinecode test`, or diff two revisions directly via `cinecode compare`:

```bash
cinecode test --update-snapshots --report-html output/test-report.html
cinecode compare main.ts candidate.ts --frames 10 --fail-on-difference --json
```
