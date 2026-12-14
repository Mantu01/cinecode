---
id: reference-cli-inspect
title: cinecode inspect
description: Print the resolved timeline for a composition
kind: reference
contract:
  type: cli
  target: inspect
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/cli/index.md
  - reference/cli/global-options.md
---

# `cinecode inspect`

Print the resolved timeline for a composition

<!-- GENERATED:START id="contract" -->
- **Usage:** `cinecode inspect [entry]`
- **Category / Kind:** product / read (outcome: report)
- **Aliases:** none
- **Reads:** cinecode.config.ts, source composition
- **Writes:** none
- **Machine Result Keys:** `composition`, `tracks`, `manifest`, `compositions`, `timelines`, `scenes`, `characters`, `motions`, `assets`, `explain`, `references`, `resolution`, `fps`, `duration`, `totalFrames`, `background`, `validation`, `clips`, `clipInventory`, `materials3d`, `audioBuses`, `deep`, `format`, `graph`, `determinism`, `color`
<!-- GENERATED:END -->

## Options

<!-- GENERATED:START id="options" -->
| Flags | Group | Default | Description |
| --- | --- | --- | --- |
| `--file <path>` | Target | unset | Standalone composition file (file mode) |
| `-c, --composition <name>` | Target | unset | Composition name (requires --file) |
| `--timeline <id>` | Target | unset | Timeline id from main.ts |
| `--scene <id>` | Target | unset | Scene id from main.ts |
| `-f, --frame <number>` | Target | unset | Show clips active at frame |
| `--time <time>` | Target | unset | Show clips active at time |
| `--deep` | Execution & Cache | `false` | Generate deep dependency graph across audio, visual, and effects |
| `--format <format>` | Format & Encoding | unset | Graph output format: dot, mermaid, ascii |
| `--depth <number>` | Execution & Cache | `3` | Max clip nesting depth to display |
| `--artifact <path>` | Target | unset | Report digest and colour tags of an artifact |
| `--compare-digest <hash>` | Execution & Cache | unset | Compare artifact digest against expected SHA-256 |
<!-- GENERATED:END -->

## Example

```bash
cinecode inspect ./composition.ts
```
