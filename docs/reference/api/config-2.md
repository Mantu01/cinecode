---
id: reference-api-config-2
title: cinecode/config (2/2)
description: API exports shard 2 for cinecode/config.
kind: reference
contract:
  type: api
  target: ./config
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/config.md
---

# `cinecode/config` (Part 2/2)

Shard 2 of 2 for `cinecode/config`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `resolveConfigChain` | function | `(configPath: string): Promise<CinecodeConfig>` |
| `resolveConfigPath` | function | `(configPath: string \| undefined, cwd?: string): string` |
| `resolveFps` | function | `(value: number): number` |
| `resolveProjectLocation` | function | `(options?: ProjectLocationOptions): ProjectLocation` |
| `resolveResolution` | function | `(presetOrValue: string): { width: number; height: number; }` |
| `SCHEMA_VERSION` | const | `2` |
| `substituteEnvVars` | function | `(input: string, options?: EnvSubstitutionOptions): string` |
| `substituteEnvVarsDeep` | function | `<T>(value: T, options?: EnvSubstitutionOptions): T` |
| `substituteEnvVarsWithReport` | function | `(input: string, options?: EnvSubstitutionOptions): EnvSub...` |
| `validateAuthoringConfig` | function | `(raw: unknown, configPath?: string): ValidationResult` |
| `validateConfig` | function | `(config: CinecodeConfig, configPath: string, root?: strin...` |
| `validateConfigWithZod` | function | `(config: unknown): ZodValidationResult` |
| `validateNormalizedConfig` | function | `(config: unknown, configPath?: string): ValidationResult` |
| `validateNormalizedConfigWithZod` | function | `(config: unknown): ZodValidationResult` |
| `ValidationResult` | interface | `ValidationResult` |
| `VideoConfigSchema` | const | `z.ZodObject<{ width: z.ZodNumber; height: z.ZodNumber; fp...` |
| `ZodValidationResult` | interface | `ZodValidationResult` |
<!-- GENERATED:END -->
