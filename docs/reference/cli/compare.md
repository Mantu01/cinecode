---
id: reference-cli-compare
title: cinecode compare
description: Pixel-diff or semantic-diff two compositions
kind: reference
contract:
  type: cli
  target: compare
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/cli/index.md
  - reference/cli/global-options.md
---

# `cinecode compare`

Pixel-diff or semantic-diff two compositions

<!-- GENERATED:START id="contract" -->
- **Usage:** `cinecode compare <file-a> <file-b>`
- **Category / Kind:** resource / read (outcome: report)
- **Aliases:** none
- **Reads:** source compositions, cinecode.config.ts
- **Writes:** diff image file (optional)
- **Machine Result Keys:** `similarity`, `diff`, `metrics`, `images`, `identical`, `frames`, `averageDifference`, `maxDifference`, `worstFrames`
<!-- GENERATED:END -->

## Options

<!-- GENERATED:START id="options" -->
| Flags | Group | Default | Description |
| --- | --- | --- | --- |
| `--composition-a <name>` | Target | unset | Composition name in first file |
| `--composition-b <name>` | Target | unset | Composition name in second file |
| `--diff <path>` | Target | unset | Write a side-by-side diff image of the worst frame |
| `-n, --frames <number>` | Execution & Cache | `10` | Frames to compare |
| `--seed <number>` | Execution & Cache | `42` | Deterministic seed |
| `--concurrency <number>` | Execution & Cache | `4` | Render workers |
| `--fail-on-difference` | Execution & Cache | `false` | Exit non-zero when any pixel differs |
<!-- GENERATED:END -->

## Example

```bash
cinecode compare ./a.ts ./b.ts
```
