---
id: reference-schemas-config
title: Config JSON Schema
description: Draft-07 JSON Schema contract for cinecode.config.ts.
kind: reference
contract:
  type: schema
  target: cinecode.schema.json
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/config/index.md
  - reference/cli/schema.md
---

# Config JSON Schema

Inspect offline via `cinecode schema config --json`.

<!-- GENERATED:START id="schema" -->
- **$schema:** `http://json-schema.org/draft-07/schema#`
- **Top-level keys:** `$schema`, `extends`, `schemaVersion`, `project`, `video`, `images`, `dev`, `binaries`, `mediaLimits`, `allowCoLocatedMedia`, `allowNetwork`, `cloudMedia`, `render`, `audio`, `fonts`, `concurrency`, `overwrite`, `gitignore`, `plugins`, `pluginAllowlist`, `pluginPrecedence`, `autoDiscoverPlugins`, `ignorePatterns`, `agentRules`
<!-- GENERATED:END -->
