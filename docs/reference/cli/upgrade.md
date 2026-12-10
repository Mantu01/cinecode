---
id: reference-cli-upgrade
title: cinecode upgrade
description: Migrate config schema and check for Cinecode upgrades
kind: reference
contract:
  type: cli
  target: upgrade
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/cli/index.md
  - reference/cli/global-options.md
---

# `cinecode upgrade`

Migrate config schema and check for Cinecode upgrades

<!-- GENERATED:START id="contract" -->
- **Usage:** `cinecode upgrade`
- **Category / Kind:** maintenance / read (outcome: report)
- **Aliases:** none
- **Reads:** package.json, cinecode.config.ts
- **Writes:** cinecode.config.ts (with --write)
- **Machine Result Keys:** `current`, `latest`, `currentVersion`, `requiresConfirm`, `latestVersion`, `hasUpgrade`, `upToDate`, `checkFailed`, `upgradeCommand`, `networkTarget`, `changelogUrl`, `breakingChanges`, `configPath`, `originalVersion`, `targetVersion`, `modified`, `migrationsApplied`, `changedFiles`, `diff`, `write`, `dryRun`
<!-- GENERATED:END -->

## Options

<!-- GENERATED:START id="options" -->
| Flags | Group | Default | Description |
| --- | --- | --- | --- |
| `--config <path>` | Global | unset | Config file path |
| `--root <dir>` | Global | unset | Project root directory |
| `--from <version>` | Target | unset | Expected source schema version (e.g. 1) |
| `--to <version>` | Target | unset | Target schema version (e.g. 2) |
| `--write` | Execution & Cache | `false` | Apply config schema migrations atomically |
| `--dry-run` | Execution & Cache | `false` | Preview config migrations without writing |
| `--confirm` | Execution & Cache | `false` | Explicitly allow the npm network request |
<!-- GENERATED:END -->

## Example

```bash
cinecode upgrade
```
