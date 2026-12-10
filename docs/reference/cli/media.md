---
id: reference-cli-media
title: cinecode media
description: List, search, download, or inspect project media assets
kind: reference
contract:
  type: cli
  target: media
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/cli/index.md
  - reference/cli/global-options.md
---

# `cinecode media`

List, search, download, or inspect project media assets

<!-- GENERATED:START id="contract" -->
- **Usage:** `cinecode media <action> [arg]`
- **Category / Kind:** resource / read (outcome: report)
- **Aliases:** `media:list`, `media:download`
- **Reads:** cinecode.config.ts, media/, main.ts
- **Writes:** media/ (on download), report file (with --out)
- **Machine Result Keys:** `action`, `media`, `total`, `missing`, `unused`, `downloaded`, `skipped`, `failed`, `files`, `file`, `type`, `size`, `exists`, `metadata`, `query`, `matches`, `remoteSearched`


## Subcommands

- `cinecode media list`: List discovered and referenced media files
- `cinecode media search <query>`: Search project media entries by substring
- `cinecode media download [--confirm]`: Download configured cloudMedia assets
- `cinecode media inspect <file>`: Inspect container, codec, and duration metadata
<!-- GENERATED:END -->

## Options

<!-- GENERATED:START id="options" -->
| Flags | Group | Default | Description |
| --- | --- | --- | --- |
| `--type <type>` | Target | unset | Filter by media type: video, image, audio, font, lut |
| `--only <name>` | Target | unset | Filter by media entry name or substring |
| `--missing` | Target | `false` | Only show referenced but missing media |
| `-o, --out <path>` | Target | unset | Write listing output to a file |
| `--force` | Execution & Cache | `false` | Re-download existing media files |
| `--confirm` | Execution & Cache | `false` | Allow network access for media download or search |
| `--allow-network` | Execution & Cache | `false` | Allow network access for cloud media downloads |
| `--timeout-ms <ms>` | Execution & Cache | unset | Download or probe request timeout in milliseconds |
<!-- GENERATED:END -->

## Example

```bash
cinecode media list
```
