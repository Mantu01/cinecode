---
id: reference-cli-exit-codes
title: CLI Exit Codes
description: Deterministic exit code table and CCxxxx mapping rules.
kind: reference
contract:
  type: cli-exit-codes
  target: EXIT_CODES
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/cli/index.md
  - messages/index.md
---

# CLI Exit Codes

Machine envelope `schemaVersion`: `1`.

<!-- GENERATED:START id="exits" -->
| Code | Name | Meaning |
| --- | --- | --- |
| `0` | `success` | command completed |
| `1` | `runtime` | render, pipeline or unexpected failure |
| `2` | `usage` | invalid arguments, flags or command |
| `3` | `validation` | config, media, timeline or plugin validation failure |
| `4` | `environment` | missing binary or network failure |
| `78` | `unsupportedRuntime` | Node.js version below the declared minimum (exit 78, no other work done) |
| `130` | `cancelled` | cancelled by user or timeout |
<!-- GENERATED:END -->
