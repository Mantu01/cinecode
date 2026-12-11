import "./renderer/canvas-init.js";
/** Current Cinecode package version. */
export { CINECODE_VERSION } from "./version.js";

// Authoring API (P22)
export {
  compose,
  track,
  sequence,
  parallel,
  scene,
  stack,
  row,
  column,
  grid,
  group,
  text,
  image,
  clip,
  shape,
  solid,
  gradient,
  gradientMesh,
  adjustment,
  audio,
  sound,
  tts,
  subtitles,
  canvas,
  model3d,
  multiCamera,
  text3d,
  svg,
  particle,
  noise,
  audioVisualizer,
  dataViz,
  meshWarp,
  sticker,
  chromakey,
  component,
  typography,
  proceduralTexture,
  uiOverlay,
  crossfade,
  wipe,
  push,
  slide,
  dissolve,
  fade,
  fadeWhite,
  iris,
  irisOpen,
  irisClose,
  zoom,
  spin,
  wipeDiagonal,
  wipeCurve,
  makeTransition,
} from "./authoring/index.js";
export type { CanvasBuilderOptions } from "./authoring/index.js";
export type {
  ComposeOptions,
  ComposeChild,
  ChainableNode,
  MediaRef,
  MediaInput,
  MotionSpec,
  KeyframeSpec,
  DuckOptions,
  TrackOptions,
  TrackBuilderResult,
} from "./authoring/index.js";
export type {
  Composition,
  Timeline,
  Clip,
  CanvasClip,
  CanvasDrawContext,
  RenderFormat,
  CinecodeConfig,
} from "./core/types/index.js";
export { cubicBezier } from "./core/easing/index.js";
export { seconds, frames, timeInputToFrames, durationToFrames, framesToSeconds } from "./core/time/index.js";

// Definition helpers
export {
  defineMain,
  defineTimeline,
  defineScene,
  defineImage,
  defineAudio,
  defineConfig,
  defineComponent,
  defineSound,
  trackKind,
} from "./core/define/definitions.js";
export { composition, timeline, audioTrack, subtitleTrack } from "./core/clips/builders.js";
export type {
  ComponentDef,
  SoundDef,
  SoundContext,
  SceneDef,
  SceneDefOptions,
  ImageBuildContext,
  ImageDef,
  ImageDefOptions,
  AudioBuildContext,
  AudioDef,
  AudioDefInput,
  TimelineDefInput,
} from "./core/define/definitions.js";
export { defineEffect } from "./effects/engine.js";
export type { EffectDefinition } from "./effects/engine.js";
export { defineTransition, BUILTIN_TRANSITION_NAMES } from "./transitions/index.js";
export type { TransitionDefinition } from "./transitions/index.js";

// Plugin SDK
export {
  PLUGIN_API_VERSION,
  definePlugin,
  defineManifest,
  hook,
  effectPlugin,
  transitionPlugin,
  audioProcessorPlugin,
  commandPlugin,
} from "./plugin/sdk.js";
export type {
  CinecodePlugin,
  PluginManifest,
  PluginHooks,
  PluginKind,
} from "./plugin/types.js";

// Programmatic Render API
export { render } from "./api/render.js";
export type { RenderApiOptions, RenderApiResult } from "./api/render.js";
export { renderFrame, renderStill, renderSplitScreen } from "./renderer/engine.js";
export type { RenderContext, RenderResult } from "./renderer/engine.js";

// Config helpers
export { loadConfig } from "./config/schema.js";
export type { LoadConfigOptions } from "./config/schema.js";
export { validateConfigWithZod, CinecodeConfigSchema } from "./config/zod-schema.js";
export type { InferredCinecodeConfig } from "./config/zod-schema.js";
export { generateSchema, generateSchemaJson } from "./config/json-schema.js";
export { ConfigMigrationEngine } from "./config/migration/engine.js";

// Error & Deprecation API
export {
  ErrorCode,
  ErrorMessages,
  FIX_HINTS,
  createError,
  isCinecodeError,
  formatError,
} from "./errors/codes.js";
export type { CinecodeError } from "./errors/codes.js";
export { recordDegradation, pendingDegradations, deprecate } from "./errors/degradations.js";
export type { Degradation } from "./errors/degradations.js";
export { exitCodeForError, EXIT_CODES } from "./cli/shared/exit-codes.js";
