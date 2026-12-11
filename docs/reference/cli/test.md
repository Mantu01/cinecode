---
id: reference-cli-test
title: cinecode test
description: Run deterministic golden frame and snapshot tests across compositions
kind: reference
contract:
  type: cli
  target: test
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/cli/index.md
  - reference/cli/global-options.md
---

# `cinecode test`

Run deterministic golden frame and snapshot tests across compositions

<!-- GENERATED:START id="contract" -->
- **Usage:** `cinecode test [file]`
- **Category / Kind:** product / read (outcome: report)
- **Aliases:** none
- **Reads:** cinecode.config.ts, source compositions, .cinecode/golden
- **Writes:** .cinecode/golden (with --update-snapshots), HTML report (with --report-html)
- **Machine Result Keys:** `total`, `passed`, `failed`, `updated`, `skipped`, `reportPath`, `cases`
<!-- GENERATED:END -->

## Options

<!-- GENERATED:START id="options" -->
| Flags | Group | Default | Description |
| --- | --- | --- | --- |
| `--file <path>` | Target | unset | Standalone composition file (file mode) |
| `-c, --composition <name>` | Target | unset | Composition name (requires --file) |
| `--timeline <id>` | Target | unset | Timeline id from main.ts |
| `--scene <id>` | Target | unset | Scene id from main.ts |
| `-n, --frames <count>` | Execution & Cache | `3` | Sample frames per composition (default 3) |
| `--seed <number>` | Execution & Cache | `42` | Deterministic seed |
| `--golden-dir <dir>` | Target | unset | Directory storing baseline golden PNGs |
| `--update-snapshots` | Execution & Cache | `false` | Write or overwrite golden baseline PNGs |
| `--max-diff <ratio>` | Execution & Cache | `0` | Maximum allowed mismatched pixel ratio (0..1) |
| `--max-level-diff <n>` | Execution & Cache | `0` | Maximum per-channel delta allowed (0..255) |
| `--report-html <path>` | Target | unset | Write self-contained visual diff HTML report |
<!-- GENERATED:END -->

## Example

```bash
cinecode test
```
