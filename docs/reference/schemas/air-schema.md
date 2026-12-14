---
id: reference-schemas-air
title: AIR v1 Schema
description: Authoring Intermediate Representation v1 top-level contract.
kind: reference
contract:
  type: schema
  target: cinecode.air.schema.json
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/schemas/air-clips.md
  - reference/cli/schema.md
---

# AIR v1 Schema

Inspect offline via `cinecode schema air --json`. Container node types: `scene`, `sequence`, `parallel`, `stack`, `row`, `column`, `grid`, `group`.

<!-- GENERATED:START id="air" -->
| Key | Type | Required | Default |
| --- | --- | --- | --- |
| `$schema` | string | no | — |
| `ir` | string | yes | — |
| `name` | string | yes | `"untitled"` |
| `size` | union | yes | — |
| `fps` | number | yes | `30` |
| `duration` | union | no | — |
| `defaultDuration` | union | no | — |
| `readingWpm` | number | no | `180` |
| `minTextDuration` | union | no | — |
| `markers` | union | no | — |
| `workArea` | object | no | — |
| `background` | string | no | — |
| `safeArea` | boolean | no | — |
| `lang` | string | no | — |
| `audio` | object | no | — |
| `tracks` | array | yes | — |
| `outputs` | array | no | — |
<!-- GENERATED:END -->
