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
  cel,
  camera2d,
  typography,
  proceduralTexture,
  uiOverlay,
  bone,
  rig,
  lipSync,
  autoBlink,
  inkStroke,
  celShade,
  smearFrame,
  impactFrame,
  drive,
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
  BoneNodeSpec,
  BoneOptions,
  RigIKConstraint,
  RigOptions,
  LipSyncOptions,
  AutoBlinkOptions,
  SmearFrameOptions,
  ImpactFrameOptions,
} from "./authoring/index.js";
export {
  cycle,
  pingPong,
  hold,
  progress,
  timeScope,
  loopScope,
  nestedScope,
  beat,
  type TimeScopeOptions,
} from "./renderer/loops.js";
export {
  oscillate,
  triangle,
  saw,
  bounce,
  springTo,
  spin as spinMotion,
  noiseDrift,
  noiseWander,
  lissajous,
  pulse,
  remap,
} from "./renderer/motion.js";
export {
  createSpringChain,
  evaluatePendulumChain,
  squashStretch,
  sampleMotionDriver,
  type SpringChainLink,
  type SpringChainOptions,
  type PendulumChainParams,
} from "./renderer/secondary-motion.js";
export {
  poseSkeleton,
  poseSkeletonTransforms,
  humanoidSkeleton,
  type Bone,
  type Skeleton,
  type Pose,
  type SkeletonAnchor,
  type JointPositions,
  type SolvedBoneTransform,
  type SkeletonPoseResolution,
} from "./renderer/skeleton.js";
export {
  solveTwoBoneIK,
  solveFabrikIK,
  interpolatePose,
  normalizeAngleDelta,
  type IKTarget,
  type BoneConstraint,
  type TwoBoneIKResult,
  type FabrikChainLink,
  type FabrikIKResult,
} from "./renderer/ik-solver.js";
export {
  variableWidthPath,
  resolveCelShadeVectors,
  type VariableWidthPathOptions,
  type VariableWidthRibbon,
  type CelShadeConfig,
} from "./renderer/cel-ink.js";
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
  defineCharacter,
  defineMotion,
  defineSound,
  trackKind,
} from "./core/define/definitions.js";
export { ComponentRegistry, createComponentRegistry } from "./core/define/component-registry.js";
export { MotionRegistry, createMotionRegistry, resolveMotionSpec } from "./core/define/motion-presets.js";
export {
  VISEME_CODES,
  visemeIndex,
  tokenizeGraphemes,
  buildPhonemeBoundaries,
} from "./tts/phoneme-g2p.js";
export {
  analyzeAudioEnvelope,
  alignBoundariesWithAudioEnvelope,
  sampleLipSyncCurve,
} from "./tts/audio-envelope.js";
export { composition, timeline, audioTrack, subtitleTrack } from "./core/clips/builders.js";
export type {
  ComponentDef,
  CharacterDef,
  MotionDef,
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
export type { VisemeCode, PhonemeVisemeCue } from "./tts/phoneme-g2p.js";
export type { AudioEnvelopeWindow, LipSyncSample } from "./tts/audio-envelope.js";
export type { WordBoundary } from "./tts/ssml-parser.js";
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
