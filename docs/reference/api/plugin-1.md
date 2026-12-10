---
id: reference-api-plugin-1
title: cinecode/plugin (1/2)
description: API exports shard 1 for cinecode/plugin.
kind: reference
contract:
  type: api
  target: ./plugin
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/plugin.md
---

# `cinecode/plugin` (Part 1/2)

Shard 1 of 2 for `cinecode/plugin`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `AfterEncodeHookData` | interface | `AfterEncodeHookData` |
| `AfterFrameHookData` | type | `BeforeFrameHookData` |
| `AfterMixHookData` | interface | `AfterMixHookData` |
| `AfterRenderHookData` | interface | `AfterRenderHookData` |
| `assertDependencies` | function | `(plugins: readonly CinecodePlugin[]): void` |
| `audioProcessorPlugin` | function | `(name: string, version: string, hooks: CinecodePlugin["ho...` |
| `BeforeEncodeHookData` | interface | `BeforeEncodeHookData` |
| `BeforeFrameHookData` | interface | `BeforeFrameHookData` |
| `BeforeMixHookData` | interface | `BeforeMixHookData` |
| `BeforeRenderHookData` | interface | `BeforeRenderHookData` |
| `checkDependencies` | function | `(plugins: readonly CinecodePlugin[]): readonly PluginDepe...` |
| `checkPluginDeprecation` | function | `(manifest: PluginManifest, currentEngineVersion?: string)...` |
| `CinecodePlugin` | interface | `CinecodePlugin` |
| `commandPlugin` | function | `(name: string, version: string, hooks: CinecodePlugin["ho...` |
| `defineManifest` | function | `(manifest: PluginManifest): PluginManifest` |
| `definePlugin` | function | `(input: DefinePluginInput): CinecodePlugin` |
| `DefinePluginInput` | interface | `DefinePluginInput` |
| `DeprecationCheckResult` | interface | `DeprecationCheckResult` |
| `DiscoveredPlugin` | interface | `DiscoveredPlugin` |
| `discoverPluginFromPackageJson` | function | `(packageJsonPath: string): PackagePluginInfo \| null` |
| `discoverPlugins` | function | `(baseDir: string, options?: DiscoverPluginsOptions): Prom...` |
| `discoverPluginsDetailed` | function | `(baseDir: string, options?: DiscoverPluginsOptions): Prom...` |
| `DiscoverPluginsOptions` | interface | `DiscoverPluginsOptions` |
| `DiscoveryResult` | interface | `DiscoveryResult` |
| `effectPlugin` | function | `(name: string, version: string, hooks: CinecodePlugin["ho...` |
| `formatDeprecationNotice` | function | `(manifest: PluginManifest, result: DeprecationCheckResult...` |
| `getPluginRegistry` | function | `(): PluginRegistry` |
| `hook` | function | `<K extends HookName>(name: K, handler: HookHandler<K>): {...` |
| `HOOK_NAMES` | const | `readonly HookName[]` |
| `HookDataMap` | type | `HookDataMap` |
| `HookHandler` | type | `HookHandler<K>` |
| `HookName` | type | `HookName` |
| `HookRunResult` | interface | `HookRunResult<K>` |
| `isCompatibleVersion` | function | `(required: string, actual: string): boolean` |
| `loadPlugin` | function | `(spec: string, options?: LoadPluginOptions): Promise<Cine...` |
| `loadPluginFromFile` | function | `(filePath: string, options?: LoadPluginOptions): Promise<...` |
| `loadPluginFromPackage` | function | `(packageName: string, options?: LoadPluginOptions): Promi...` |
| `LoadPluginOptions` | interface | `LoadPluginOptions` |
| `loadPluginsFromConfig` | function | `(entries: readonly PluginConfigEntryLike[] \| undefined, r...` |
| `loadProjectPlugins` | function | `(config: CinecodeConfig, registry: PluginRegistry, rootDi...` |
| `manifestFromPackageJson` | function | `(packageDir: string): PluginManifest \| null` |
| `OnErrorHookData` | interface | `OnErrorHookData` |
| `PackagePluginInfo` | interface | `PackagePluginInfo` |
| `parsePluginModule` | function | `(mod: unknown, source: string): CinecodePlugin` |
| `PLUGIN_KINDS` | const | `readonly PluginKind[]` |
| `PluginConfigEntryLike` | interface | `PluginConfigEntryLike` |
| `PluginContext` | interface | `PluginContext` |
| `PluginDependencyIssue` | interface | `PluginDependencyIssue` |
| `PluginHooks` | type | `PluginHooks` |
| `PluginHotReloader` | class | `typeof PluginHotReloader` |
| `PluginKind` | type | `PluginKind` |
| `PluginManifest` | interface | `PluginManifest` |
| `PluginRegistry` | class | `typeof PluginRegistry` |
| `PluginRegistryOptions` | interface | `PluginRegistryOptions` |
| `PluginState` | type | `PluginState` |
| `PluginWatcherOptions` | interface | `PluginWatcherOptions` |
| `ProgressHookData` | interface | `ProgressHookData` |
| `readPackageMarker` | function | `(raw: unknown): PackageMarker \| null` |
| `RegisteredPlugin` | interface | `RegisteredPlugin` |
| `ResolutionChangeHookData` | interface | `ResolutionChangeHookData` |
| `ScaffoldOptions` | interface | `ScaffoldOptions` |
<!-- GENERATED:END -->
