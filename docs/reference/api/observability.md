---
id: reference-api-observability
title: cinecode/observability
description: API exports for cinecode/observability.
kind: reference
contract:
  type: api
  target: ./observability
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/index.md
---

# `cinecode/observability`

Import from `cinecode/observability` (11 exported symbol(s)).

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `emitDiagnosticNote` | function | `(message: string): void` |
| `log` | function | `(level: LogLevel, message: string, meta?: Record<string, ...` |
| `LogEntry` | interface | `LogEntry` |
| `LogFormat` | type | `LogFormat` |
| `logger` | const | `StructuredLogger` |
| `LoggerOptions` | interface | `LoggerOptions` |
| `setDiagnosticNoteSink` | function | `(sink: NoteSink \| undefined): void` |
| `setJsonMode` | function | `(enabled: boolean): void` |
| `StructuredLog` | interface | `StructuredLog` |
| `StructuredLogger` | class | `typeof StructuredLogger` |
| `StructuredLogLevel` | type | `LogLevel` |
<!-- GENERATED:END -->
