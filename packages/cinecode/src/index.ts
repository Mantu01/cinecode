/** Current Cinecode package version. */
export { CINECODE_VERSION as version } from "./version.js";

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
  video,
  shape,
  solid,
  gradient,
  colorMesh,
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
  visualizer,
  warp,
  chromaKey,
  component,
  views,
  cameraAngles,
  cel,
  camera,
  bone,
  rig,
  ink,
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
  transition,
} from "./authoring/index.js";
export type {
  CanvasBuilderOptions,
  AngleName,
  ViewAngle,
  CameraAnglesOptions,
} from "./authoring/index.js";
export type {
  BoneNodeSpec,
  BoneOptions,
  RigIKConstraint,
  RigOptions,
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
  springChain,
  pendulumChain,
  squashStretch,
  motionDriver,
  type SpringChainLink,
  type SpringChainOptions,
  type PendulumChainParams,
} from "./renderer/secondary-motion.js";
export {
  poseSkeleton,
  poseTransforms,
  type Bone,
  type Skeleton,
  type Pose,
  type SkeletonAnchor,
  type JointPositions,
  type SolvedBoneTransform,
  type SkeletonPoseResolution,
} from "./renderer/skeleton.js";
export {
  limbIk,
  fabrikIk,
  interpolatePose,
  wrapAngle,
  type IKTarget,
  type BoneConstraint,
  type TwoBoneIKResult,
  type FabrikChainLink,
  type FabrikIKResult,
} from "./renderer/ik-solver.js";
export {
  ribbonPath,
  shadeVectors,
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
export {
  seconds,
  frames,
  timeInputToFrames as toFrames,
  durationFrames,
  framesToSeconds as toSeconds,
} from "./core/time/index.js";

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
export {
  ComponentRegistry,
  componentSet,
} from "./core/define/component-registry.js";
export {
  MotionRegistry,
  motionSet,
  resolveMotion,
} from "./core/define/motion-presets.js";
export {
  visemeCodes as visemes,
  visemeIndex as visemeMap,
  tokenizeGraphemes as graphemes,
  phonemeCues as phonemes,
} from "./tts/phoneme-g2p.js";
export {
  audioEnvelope as envelope,
  alignSpeech,
  sampleViseme as visemeAt,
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
export type { WordBoundary } from "./tts/ssml-speech.js";
export { defineEffect } from "./effects/engine.js";
export type { EffectDefinition } from "./effects/engine.js";
export {
  defineTransition,
  BUILTIN_TRANSITION_NAMES as transitions,
} from "./transitions/index.js";
export type { TransitionDefinition } from "./transitions/index.js";

// Plugin SDK
export {
  PLUGIN_API_VERSION as pluginVersion,
  definePlugin,
  defineManifest,
  hook,
  effectPlugin,
  transitionPlugin,
  audioPlugin,
  commandPlugin,
} from "./plugin/sdk.js";
export type {
  CinecodePlugin,
  PluginManifest,
  PluginHooks,
  PluginKind,
} from "./plugin/types.js";

// Programmatic Render & Validate API
export { render } from "./api/render.js";
export type { RenderApiOptions, RenderApiResult } from "./api/render.js";
export { validate } from "./api/validate.js";
export type { ValidateApiOptions, ValidateApiResult } from "./api/validate.js";
export { renderFrame, renderStill, splitScreen } from "./renderer/engine.js";
export type { RenderContext, RenderResult } from "./renderer/engine.js";

// Config helpers
export { loadConfig } from "./config/schema.js";
export type { LoadConfigOptions } from "./config/schema.js";
export {
  validateZod as validateConfig,
  CinecodeConfigSchema as configSchema,
} from "./config/zod-schema.js";
export type { InferredCinecodeConfig } from "./config/zod-schema.js";
export { generateSchema, schemaJson } from "./config/json-schema.js";
export { ConfigMigrator } from "./config/migration/engine.js";

// Error & Deprecation API
export {
  ErrorCode,
  ErrorMessages as errorMessages,
  FIX_HINTS as fixHints,
  createError,
  isCinecodeError,
  formatError,
} from "./errors/codes.js";
export type { CinecodeError } from "./errors/codes.js";
export { recordDegradation, pendingDegradations, deprecate } from "./errors/degradations.js";
export type { Degradation } from "./errors/degradations.js";
export { exitCodeForError as errorExit, EXIT_CODES as exitCodes } from "./errors/exit-codes.js";
export { getBinaries, setBinaries, resetBinaries, resolveBinary } from "./binary/resolver.js";
export type { BinaryResolution, BinaryResolverConfig, ResolveBinaryOptions } from "./binary/resolver.js";
