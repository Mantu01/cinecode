---
id: reference-api-config-1
title: cinecode/config (1/2)
description: API exports shard 1 for cinecode/config.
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

# `cinecode/config` (Part 1/2)

Shard 1 of 2 for `cinecode/config`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `AudioConfigSchema` | const | `z.ZodObject<{ sampleRate: z.ZodOptional<z.ZodUnion<readon...` |
| `checkGitignoreEntries` | function | `(options: GitignoreManagerOptions): Promise<{ missing: st...` |
| `CinecodeConfigSchema` | const | `z.ZodObject<{ $schema: z.ZodOptional<z.ZodString>; extend...` |
| `CinecodeIgnore` | class | `typeof CinecodeIgnore` |
| `CinecodeIgnoreOptions` | interface | `CinecodeIgnoreOptions` |
| `CONFIG_FILENAMES` | const | `readonly ["cinecode.config.ts", "cinecode.config.js", "ci...` |
| `ConfigMigrationEngine` | class | `typeof ConfigMigrationEngine` |
| `ConfigSource` | type | `ConfigSource` |
| `configValidationCounts` | function | `(): { readonly authoring: number; readonly normalized: nu...` |
| `deepMergeConfig` | function | `(base: RawRecord, override: RawRecord): RawRecord` |
| `DEFAULT_DEV` | const | `{ readonly port: 3000; readonly host: "127.0.0.1"; readon...` |
| `DEFAULT_IGNORE_PATTERNS` | const | `readonly string[]` |
| `DEFAULT_IMAGES` | const | `{ readonly defaultFormat: "png"; readonly quality: 90; re...` |
| `DEFAULT_PROJECT` | const | `{ readonly entry: "./main.ts"; readonly sourceDir: "./src...` |
| `DEFAULT_RENDER` | const | `{ readonly fps: 30; readonly resolution: "1920x1080"; rea...` |
| `DEFAULT_VIDEO` | const | `{ readonly width: 1920; readonly height: 1080; readonly f...` |
| `defineConfig` | function | `(config: InferredCinecodeConfig): InferredCinecodeConfig` |
| `DevConfigSchema` | const | `z.ZodObject<{ port: z.ZodNumber; host: z.ZodOptional<z.Zo...` |
| `ensureGitignoreEntries` | function | `(options: GitignoreManagerOptions): Promise<string[]>` |
| `EnvSubstitutionOptions` | interface | `EnvSubstitutionOptions` |
| `EnvSubstitutionResult` | interface | `EnvSubstitutionResult` |
| `explicitPathsOf` | function | `(raw: unknown): ReadonlySet<string>` |
| `extendComposition` | function | `(base: Composition, overrides: Partial<Composition>): Com...` |
| `extendCompositionProps` | function | `(base: Composition, overrides: Partial<Composition>): Com...` |
| `findConfigFile` | function | `(dir?: string): string` |
| `findConfigUpward` | function | `(startDir: string): string \| null` |
| `findMissingEnvVars` | function | `(input: string, env?: Readonly<Record<string, string \| un...` |
| `findMissingEnvVarsDeep` | function | `(value: unknown, env?: Readonly<Record<string, string \| u...` |
| `generateSchema` | function | `(): JsonSchemaDocument` |
| `generateSchemaJson` | function | `(): string` |
| `getDefaultConfig` | function | `(): CinecodeConfig` |
| `GitignoreManagerOptions` | interface | `GitignoreManagerOptions` |
| `IgnoreRule` | interface | `IgnoreRule` |
| `ImageConfigSchema` | const | `z.ZodObject<{ defaultFormat: z.ZodEnum<{ png: "png"; jpg:...` |
| `InferredCinecodeConfig` | type | `{ $schema?: string; extends?: string; schemaVersion?: 2 \|...` |
| `JsonSchemaDocument` | type | `JsonSchemaDocument` |
| `JsonSchemaNode` | type | `Readonly<Record<string, unknown>>` |
| `loadCinecodeIgnore` | function | `(projectRoot: string, options?: CinecodeIgnoreOptions): C...` |
| `loadConfig` | function | `(configPath: string, options?: LoadConfigOptions): Promis...` |
| `loadConfigDocument` | function | `(configPath: string, options?: LoadConfigOptions): Promis...` |
| `LoadConfigOptions` | interface | `LoadConfigOptions` |
| `LoadedConfig` | interface | `LoadedConfig` |
| `mergeConfigInheritance` | function | `(configPath: string, raw: RawRecord): Promise<RawRecord>` |
| `MigrationResult` | interface | `MigrationResult` |
| `MigrationStepResult` | interface | `MigrationStepResult` |
| `normalizeConfig` | function | `(raw: Record<string, unknown>): CinecodeConfig` |
| `NormalizedCinecodeConfigSchema` | const | `z.ZodObject<{ $schema: z.ZodOptional<z.ZodString>; extend...` |
| `parseIgnoreContent` | function | `(content: string): readonly IgnoreRule[]` |
| `parseResolutionString` | function | `(value: string \| undefined): { width: number; height: num...` |
| `ProjectLocation` | interface | `ProjectLocation` |
| `ProjectLocationOptions` | interface | `ProjectLocationOptions` |
| `removeGitignoreEntries` | function | `(options: GitignoreManagerOptions): Promise<void>` |
| `RenderConfigSchema` | const | `z.ZodObject<{ crf: z.ZodOptional<z.ZodNumber>; content: z...` |
<!-- GENERATED:END -->
