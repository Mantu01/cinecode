---
id: reference-api-errors
title: cinecode/errors
description: API exports for cinecode/errors.
kind: reference
contract:
  type: api
  target: ./errors
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/index.md
---

# `cinecode/errors`

Import from `cinecode/errors` (27 exported symbol(s)).

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `categorizeError` | function | `(code: string): string` |
| `CinecodeError` | interface | `CinecodeError` |
| `cleanStackTrace` | function | `(stack: string \| undefined, maxFrames?: number): string \|...` |
| `CodeFrameOptions` | interface | `CodeFrameOptions` |
| `createError` | function | `(code: ErrorCode, params?: Record<string, string \| number...` |
| `Degradation` | interface | `Degradation` |
| `degradationCode` | function | `(message: string): string` |
| `degrade` | function | `<T>(record: Omit<Degradation, "code"> & { readonly code: ...` |
| `deprecate` | function | `(symbol: string, replacement: string, since?: string): void` |
| `ErrorCode` | enum | `typeof ErrorCode` |
| `ErrorLocation` | interface | `ErrorLocation` |
| `ErrorMessages` | const | `Record<ErrorCode, string>` |
| `ErrorOptions` | interface | `ErrorOptions` |
| `errorPath` | function | `(error: CinecodeError): string \| undefined` |
| `extractCodeFrame` | function | `(filePath: string \| undefined, line: number \| undefined, ...` |
| `extractCodeFrameForLocation` | function | `(location: ErrorLocation \| undefined, color?: boolean): s...` |
| `extractUserModuleLocation` | function | `(error: unknown, fallbackFile?: string): ErrorLocation \| ...` |
| `FIX_HINTS` | const | `Record<ErrorCode, string>` |
| `formatError` | function | `(error: CinecodeError, verbose?: boolean, color?: boolean...` |
| `formatErrorReport` | function | `(errors: CinecodeError[]): string` |
| `isCinecodeError` | function | `(error: unknown): error is CinecodeError` |
| `isUserModuleLikeError` | function | `(error: unknown): error is UserModuleLikeError` |
| `mapUserModuleError` | function | `(error: unknown, fallbackFile?: string): CinecodeError` |
| `parseStackLocation` | function | `(stack: string \| undefined, preferredFile?: string): Erro...` |
| `pendingDegradations` | function | `(): readonly Degradation[]` |
| `pendingNotes` | function | `(): readonly string[]` |
| `pendingWarnings` | function | `(): readonly WarningRecord[]` |
| `recordDegradation` | function | `(degradation: Degradation): void` |
| `recordNote` | function | `(message: string): void` |
| `recordWarning` | function | `(warning: WarningRecord): void` |
| `resetDiagnostics` | function | `(): void` |
| `resolveUserModuleErrorCode` | function | `(error: { readonly code?: string; readonly cause?: unknow...` |
| `stripAnsi` | function | `(text: string): string` |
| `takeDegradations` | function | `(): Degradation[]` |
| `takeWarnings` | function | `(): WarningRecord[]` |
| `unwrapCauseChain` | function | `(error: unknown): Error[]` |
| `UserModuleLikeError` | interface | `UserModuleLikeError` |
| `WarningRecord` | interface | `WarningRecord` |
| `wrapError` | function | `(error: unknown, code: ErrorCode, params?: Record<string,...` |
<!-- GENERATED:END -->
