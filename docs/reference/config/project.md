---
id: reference-config-project
title: "Project & Roots Config"
description: Entry, Four Roots, inheritance, and agent bootloader settings.
kind: reference
contract:
  type: config
  target: project
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/config/index.md
---

# Project & Roots Config

Entry, Four Roots, inheritance, and agent bootloader settings.

<!-- GENERATED:START id="fields" -->
| Key | Type | Default | Consumers |
| --- | --- | --- | --- |
| `$schema` | string | — | `src/config/zod-schema.ts` |
| `extends` | string | — | `src/config/inherit.ts`, `src/config/schema.ts` |
| `schemaVersion` | 1 or 2 | — | `src/cli/output/reporter-envelope.ts`, `src/cli/output/run-report.ts` |
| `project` | object (entry, sourceDir, mediaDi... | `{"entry":"./main.ts","so... | `src/binary/resolver.ts`, `src/cli/commands/create-verify.ts` |
| `project.entry` | string | `"./main.ts"` | `src/cli/commands/create-verify.ts`, `src/cli/parse/set-overrides.ts` |
| `project.sourceDir` | string | `"./src"` | `src/cli/commands/plugin.ts`, `src/cli/parse/set-overrides.ts` |
| `project.mediaDir` | string | `"./media"` | `src/cli/parse/set-overrides.ts`, `src/config/roots.ts` |
| `project.outputDir` | string | `"./output"` | `src/cli/parse/set-overrides.ts`, `src/config/roots.ts` |
| `project.cacheDir` | string | `".cinecode/cache"` | `src/cli/parse/set-overrides.ts`, `src/config/roots.ts` |
| `project.unsafeAllowExternalPaths` | boolean | — | `src/binary/resolver.ts`, `src/cli/commands/plugin.ts` |
| `concurrency` | integer or "auto" | `"auto"` | `src/api/render.ts`, `src/cli/commands/compare.ts` |
| `overwrite` | boolean | `false` | `src/api/render.ts`, `src/audio/muxer.ts` |
| `gitignore` | boolean | `true` | `src/cli/commands/doctor.ts`, `src/cli/gate/validation-engine.ts` |
| `agentRules` | boolean | `true` | `src/agent/bootloader.ts`, `src/cli/pipeline/preview-host.ts` |
<!-- GENERATED:END -->
