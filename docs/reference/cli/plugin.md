---
id: reference-cli-plugin
title: cinecode plugin
description: Manage installed plugins
kind: reference
contract:
  type: cli
  target: plugin
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/cli/index.md
  - reference/cli/global-options.md
---

# `cinecode plugin`

Manage installed plugins

<!-- GENERATED:START id="contract" -->
- **Usage:** `cinecode plugin <action> [name]`
- **Category / Kind:** resource / read (outcome: report)
- **Aliases:** none
- **Reads:** cinecode.config.ts, package.json, plugin manifests
- **Writes:** plugin files (scaffold)
- **Machine Result Keys:** `plugins`, `action`, `target`, `files`, `verify`, `blockedParentLeaks`


## Subcommands

- `cinecode plugin list [--verify]`: List installed project plugins and SHA-256 status
- `cinecode plugin init [name] [--type <type>]`: Scaffold a local project plugin under plugins/
<!-- GENERATED:END -->

## Options

<!-- GENERATED:START id="options" -->
| Flags | Group | Default | Description |
| --- | --- | --- | --- |
| `--type <type>` | Format & Encoding | `"effect"` | Plugin template type: effect, transition, audio-effect, clip-type |
| `--desc <description>` | Target | `""` | Plugin description |
| `-a, --author <author>` | Target | `""` | Author name |
| `--force` | Execution & Cache | `false` | Overwrite an existing plugin directory |
| `--verify` | Execution & Cache | `false` | Compute and display SHA-256 hashes for installed plugins |
<!-- GENERATED:END -->

## Example

```bash
cinecode plugin list
```
