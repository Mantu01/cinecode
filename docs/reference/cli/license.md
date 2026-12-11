---
id: reference-cli-license
title: cinecode license
description: Display license and SPDX identifier
kind: reference
contract:
  type: cli
  target: license
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/cli/index.md
  - reference/cli/global-options.md
---

# `cinecode license`

Display license and SPDX identifier

<!-- GENERATED:START id="contract" -->
- **Usage:** `cinecode license`
- **Category / Kind:** maintenance / read (outcome: report)
- **Aliases:** `licence`
- **Reads:** package license metadata
- **Writes:** none
- **Machine Result Keys:** `license`, `spdx`, `version`, `summary`
<!-- GENERATED:END -->

## Options

<!-- GENERATED:START id="options" -->
| Flags | Group | Default | Description |
| --- | --- | --- | --- |
| *(none)* | — | — | Command-specific flags: none (accepts Global Options) |
<!-- GENERATED:END -->

## Example

```bash
cinecode license
```
