---
id: reference-cli-schema
title: cinecode schema
description: Print the Cinecode JSON Schema (config or AIR)
kind: reference
contract:
  type: cli
  target: schema
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/cli/index.md
  - reference/cli/global-options.md
---

# `cinecode schema`

Print the Cinecode JSON Schema (config or AIR)

<!-- GENERATED:START id="contract" -->
- **Usage:** `cinecode schema [config|air]`
- **Category / Kind:** maintenance / read (outcome: report)
- **Aliases:** none
- **Reads:** cinecode.schema.json, cinecode.air.schema.json
- **Writes:** stdout
- **Machine Result Keys:** `kind`, `schema`
<!-- GENERATED:END -->

## Options

<!-- GENERATED:START id="options" -->
| Flags | Group | Default | Description |
| --- | --- | --- | --- |
| *(none)* | — | — | Command-specific flags: none (accepts Global Options) |
<!-- GENERATED:END -->

## Example

```bash
cinecode schema config
```
