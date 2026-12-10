export type {
  PluginKind,
  HookName,
  HookDataMap,
  HookHandler,
  HookRunResult,
  PluginManifest,
  PluginHooks,
  PluginContext,
  PluginState,
  RegisteredPlugin,
  CinecodePlugin,
  BeforeRenderHookData,
  AfterRenderHookData,
  BeforeFrameHookData,
  AfterFrameHookData,
  BeforeEncodeHookData,
  AfterEncodeHookData,
  BeforeMixHookData,
  AfterMixHookData,
  ProgressHookData,
  WarningHookData,
  ResolutionChangeHookData,
  OnErrorHookData,
} from "./types.js";
export { HOOK_NAMES } from "./types.js";
export { PluginRegistry, getPluginRegistry, setPluginRegistry, type PluginRegistryOptions } from "./registry.js";
export {
  loadPlugin,
  loadPluginFromFile,
  loadPluginFromPackage,
  parsePluginModule,
  discoverPluginFromPackageJson,
  checkDependencies,
  assertDependencies,
  isCompatibleVersion,
  loadPluginsFromConfig,
  loadProjectPlugins,
  type LoadPluginOptions,
  type PackagePluginInfo,
  type PluginDependencyIssue,
  type PluginConfigEntryLike,
} from "./loader.js";
export {
  discoverPlugins,
  discoverPluginsDetailed,
  readPackageMarker,
  manifestFromPackageJson,
  type DiscoveredPlugin,
  type DiscoverPluginsOptions,
  type DiscoveryResult,
} from "./discover.js";
export {
  definePlugin,
  defineManifest,
  hook,
  effectPlugin,
  transitionPlugin,
  audioProcessorPlugin,
  commandPlugin,
  PLUGIN_KINDS,
  type DefinePluginInput,
} from "./sdk.js";

export {
  checkPluginDeprecation,
  formatDeprecationNotice,
  type DeprecationCheckResult,
} from "./deprecation.js";

export {
  PluginHotReloader,
  type PluginWatcherOptions,
} from "./hot-reload.js";

export {
  scaffoldPlugin,
  type ScaffoldOptions,
  type ScaffoldResult,
  type TemplateType,
} from "./scaffold/index.js";

