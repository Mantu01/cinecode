---
id: reference-index
title: Reference Index
description: Complete contract-driven API, CLI, configuration, and schema reference.
kind: index
contract:
  type: router
  target: reference
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 800
related:
  - reference/api/index.md
  - reference/cli/index.md
  - reference/config/index.md
  - reference/schemas/index.md
---

# Reference Index

All reference pages are generated directly from compiled `packages/cinecode/dist/` artifacts and validated against zero-drift CI gates.

## Sections

- [API Reference](./api/index.md) — Every subpath in `package.json` `"exports"` and exported `.d.ts` symbols.
- [CLI Reference](./cli/index.md) — Canonical commands, global options, exit codes, and `--json` result envelopes.
- [Configuration Reference](./config/index.md) — Sharded `cinecode.config.ts` fields, defaults, and internal AST consumers.
- [Schemas Reference](./schemas/index.md) — Draft-07 config schema, AIR v1 intermediate representation, and manifest contract.
- [Error Code Catalog](../messages/index.md) — Micro-pages for every `CCxxxx` code (`cinecode explain <CCxxxx>`).
