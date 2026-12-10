---
id: reference-api-cli-main
title: cinecode/cli/main.js
description: API exports for cinecode/cli/main.js.
kind: reference
contract:
  type: api
  target: ./cli/main.js
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/index.md
---

# `cinecode/cli/main.js`

Import from `cinecode/cli/main.js` (11 exported symbol(s)).

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `createProgram` | function | `(showAll?: boolean): Command` |
| `EXIT_CODE_MEANINGS` | const | `Readonly<Record<"success" \| "runtime" \| "usage" \| "valida...` |
| `EXIT_CODES` | const | `{ readonly success: 0; readonly runtime: 1; readonly usag...` |
| `exitCodeForError` | function | `(code: ErrorCode \| string): number` |
| `ExitSignal` | class | `typeof ExitSignal` |
| `MACHINE_SCHEMA_VERSION` | const | `1` |
| `MachineReport` | type | `MachineEnvelope` |
| `runCli` | function | `(argv?: readonly string[], options?: RunCliOptions): Prom...` |
| `RunCliOptions` | interface | `RunCliOptions` |
| `runReport` | const | `RunReport` |
| `validateMachineReport` | function | `(value: unknown): string[]` |
<!-- GENERATED:END -->
