---
id: reference-api-plugin-2
title: cinecode/plugin (2/2)
description: API exports shard 2 for cinecode/plugin.
kind: reference
contract:
  type: api
  target: ./plugin
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/plugin.md
---

# `cinecode/plugin` (Part 2/2)

Shard 2 of 2 for `cinecode/plugin`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `scaffoldPlugin` | function | `(options: ScaffoldOptions): ScaffoldResult` |
| `ScaffoldResult` | interface | `ScaffoldResult` |
| `setPluginRegistry` | function | `(registry: PluginRegistry \| null): void` |
| `TemplateType` | type | `TemplateType` |
| `transitionPlugin` | function | `(name: string, version: string, hooks: CinecodePlugin["ho...` |
| `WarningHookData` | interface | `WarningHookData` |
<!-- GENERATED:END -->
