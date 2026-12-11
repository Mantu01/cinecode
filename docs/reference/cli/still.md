---
id: reference-cli-still
title: cinecode still
description: Render a single frame to PNG, JPEG, or WebP
kind: reference
contract:
  type: cli
  target: still
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/cli/index.md
  - reference/cli/global-options.md
---

# `cinecode still`

Render a single frame to PNG, JPEG, or WebP

<!-- GENERATED:START id="contract" -->
- **Usage:** `cinecode still`
- **Category / Kind:** product / write (outcome: artifact)
- **Aliases:** none
- **Reads:** cinecode.config.ts, source timelines and assets
- **Writes:** output image file
- **Machine Result Keys:** `composition`, `frame`, `output`, `format`, `explain`, `dryRun`
<!-- GENERATED:END -->

## Options

<!-- GENERATED:START id="options" -->
| Flags | Group | Default | Description |
| --- | --- | --- | --- |
| `--file <path>` | Target | unset | Standalone composition file (file mode) |
| `-c, --composition <name>` | Target | unset | Composition name (requires --file) |
| `--timeline <id>` | Target | unset | Timeline id from main.ts |
| `--scene <id>` | Target | unset | Scene id from main.ts |
| `-f, --frame <number>` | Target | unset | Frame number |
| `--time <time>` | Target | unset | Time (00:00:01.000) |
| `-o, --out <path>` | Target | unset | Output file path |
| `--format <format>` | Format & Encoding | unset | Output format: png, jpg, webp, avif, svg, pdf |
| `--resolution <WxH>` | Format & Encoding | unset | Resolution override (e.g. 1920x1080) |
| `--width <number>` | Format & Encoding | unset | Output width in pixels |
| `--height <number>` | Format & Encoding | unset | Output height in pixels |
| `--transparent` | Format & Encoding | `false` | Preserve transparent background (alpha) |
| `-q, --quality <n>` | Format & Encoding | unset | Image compression quality (1-100) |
| `--seed <number>` | Execution & Cache | unset | Deterministic seed |
| `--dry-run` | Execution & Cache | `false` | Print render plan without rendering |
| `--explain` | Execution & Cache | `false` | Print resolved parameters and their origins without rendering |
| `--profile` | Execution & Cache | `false` | Collect and report per-target timing and performance breakdown |
<!-- GENERATED:END -->

## Example

```bash
cinecode still --file ./composition.ts --frame 0
```
