---
id: reference-cli-validate
title: cinecode validate
description: Validate configuration, compositions, media, fonts, and ignore rules
kind: reference
contract:
  type: cli
  target: validate
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/cli/index.md
  - reference/cli/global-options.md
---

# `cinecode validate`

Validate configuration, compositions, media, fonts, and ignore rules

<!-- GENERATED:START id="contract" -->
- **Usage:** `cinecode validate`
- **Category / Kind:** product / read (outcome: report)
- **Aliases:** `check`
- **Reads:** cinecode.config.ts, source timelines and assets
- **Writes:** none
- **Machine Result Keys:** `valid`, `mode`, `stoppedAtGate`, `notes`, `contract`, `categories`, `errors`, `warnings`, `manifest`, `config`, `references`
<!-- GENERATED:END -->

## Options

<!-- GENERATED:START id="options" -->
| Flags | Group | Default | Description |
| --- | --- | --- | --- |
| `--mode <mode>` | Execution & Cache | `"all"` | Validation mode: all, authoring-only, media, fonts |
| `--strict` | Execution & Cache | `false` | Treat warnings as errors |
| `--fix` | Execution & Cache | `false` | Auto-fix issues where possible |
<!-- GENERATED:END -->

## Example

```bash
cinecode validate --config ./cinecode.config.ts
```
