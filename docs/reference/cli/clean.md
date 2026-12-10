---
id: reference-cli-clean
title: cinecode clean
description: Delete cache and output directories
kind: reference
contract:
  type: cli
  target: clean
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/cli/index.md
  - reference/cli/global-options.md
---

# `cinecode clean`

Delete cache and output directories

<!-- GENERATED:START id="contract" -->
- **Usage:** `cinecode clean`
- **Category / Kind:** product / destructive (outcome: none)
- **Aliases:** none
- **Reads:** .cinecode/cache, .cinecode/spool
- **Writes:** .cinecode/cache, .cinecode/spool
- **Machine Result Keys:** `deleted`, `cleaned`, `cache`, `tmp`, `output`, `prune`, `files`, `bytes`, `summary`, `dryRun`, `spoolsSwept`, `spoolsBytes`
<!-- GENERATED:END -->

## Options

<!-- GENERATED:START id="options" -->
| Flags | Group | Default | Description |
| --- | --- | --- | --- |
| `--cache` | Target | `false` | Empty cache directory |
| `--tmp` | Target | `false` | Empty temporary cache directory (.cinecode/cache/tmp) |
| `--output` | Target | `false` | Also empty output directory |
| `--all` | Target | `false` | Clean both cache and output |
| `-y, --yes` | Execution & Cache | `false` | Skip confirmation prompt |
| `--force` | Execution & Cache | `false` | Skip confirmation prompt |
| `--dry-run` | Execution & Cache | `false` | Print what would be deleted without deleting |
| `--prune` | Execution & Cache | `false` | Prune stale cache entries |
| `--delete-orphans` | Execution & Cache | `false` | Delete detected orphaned assets |
| `--prune-stale-days <days>` | Execution & Cache | unset | Prune cache entries unreferenced for N days instead of deleting everything |
<!-- GENERATED:END -->

## Example

```bash
cinecode clean --cache
```
