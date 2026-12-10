---
id: reference-cli-completion
title: cinecode completion
description: Generate shell completion script (bash, zsh, fish, powershell)
kind: reference
contract:
  type: cli
  target: completion
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/cli/index.md
  - reference/cli/global-options.md
---

# `cinecode completion`

Generate shell completion script (bash, zsh, fish, powershell)

<!-- GENERATED:START id="contract" -->
- **Usage:** `cinecode completion <shell>`
- **Category / Kind:** maintenance / read (outcome: report)
- **Aliases:** none
- **Reads:** command registry
- **Writes:** stdout
- **Machine Result Keys:** `shell`, `script`
<!-- GENERATED:END -->

## Options

<!-- GENERATED:START id="options" -->
| Flags | Group | Default | Description |
| --- | --- | --- | --- |
| *(none)* | — | — | Command-specific flags: none (accepts Global Options) |
<!-- GENERATED:END -->

## Example

```bash
cinecode completion bash
```
