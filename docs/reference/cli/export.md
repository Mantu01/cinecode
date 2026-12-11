---
id: reference-cli-export
title: cinecode export
description: Export a composition to 3D, vector, PDF, audio, HTML, or JSON
kind: reference
contract:
  type: cli
  target: export
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/cli/index.md
  - reference/cli/global-options.md
---

# `cinecode export`

Export a composition to 3D, vector, PDF, audio, HTML, or JSON

<!-- GENERATED:START id="contract" -->
- **Usage:** `cinecode export`
- **Category / Kind:** product / write (outcome: artifact)
- **Aliases:** none
- **Reads:** cinecode.config.ts, source timelines and assets
- **Writes:** exported artifact under output/ or --out
- **Machine Result Keys:** `target`, `output`, `composition`, `bytes`, `assetStats`, `extraOutputs`, `embedAssets`, `optimize`, `pages`, `dpi`, `explain`, `dryRun`
<!-- GENERATED:END -->

## Options

<!-- GENERATED:START id="options" -->
| Flags | Group | Default | Description |
| --- | --- | --- | --- |
| `--target <format>` | Target | unset | Export target: glb, gltf, obj, svg, pdf, wav, mp3, flac, html, json |
| `--file <path>` | Target | unset | Standalone composition file (file mode) |
| `-c, --composition <name>` | Target | unset | Composition name (requires --file) |
| `--timeline <id>` | Target | unset | Timeline id from main.ts |
| `--scene <id>` | Target | unset | Scene id from main.ts |
| `-o, --out <path>` | Target | unset | Output file or directory path |
| `--embed-assets` | Format & Encoding | `false` | Embed referenced assets inline where supported |
| `--optimize` | Format & Encoding | `false` | Optimize exported vector, mesh, or bundle output |
| `--pages <range>` | Format & Encoding | unset | Page or frame selection for multi-page export |
| `--max-pages <n>` | Format & Encoding | unset | Maximum pages for multi-page PDF output |
| `--dpi <number>` | Format & Encoding | unset | Target DPI for hybrid vector/raster export |
| `--overwrite` | Execution & Cache | `false` | Overwrite existing export output |
| `--dry-run` | Execution & Cache | `false` | Print export plan without writing files |
| `--explain` | Execution & Cache | `false` | Explain resolved export parameters without writing |
<!-- GENERATED:END -->

## Example

```bash
cinecode export --target json --out ./output/scene.json
```
