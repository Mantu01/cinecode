# Package API Reference

Cinecode publishes strict subpath entrypoints declared in `packages/cinecode/package.json` with full `.d.ts` declarations.

| Specifier | Role | Key Exports |
| --- | --- | --- |
| `cinecode` | Unified public entrypoint | `compose`, `defineMain`, `defineConfig`, `defineScene`, `defineTimeline`, `defineImage`, `defineAudio`, `defineComponent`, `defineCharacter`, `defineMotion`, `track`, `sequence`, `parallel`, `scene`, `group`, `solid`, `shape`, `gradient`, `text`, `subtitles`, `image`, `video`, `audio`, `canvas`, `svg`, `model3d`, `multiCamera`, `text3d`, `particle`, `noise`, `visualizer`, `colorMesh`, `warp`, `chromaKey`, `sound`, `tts`, `adjustment`, `views`, `cameraAngles`, `rig`, `bone`, `ink`, `drive`, `cel`, `camera`, `crossfade`, `wipe`, `render`, `renderFrame`, `renderStill`, `random`, `visemes`, `phonemes`, `alignSpeech` |
| `cinecode/core` | Core IR types, factories & kinematics | `composition`, `timeline`, `track`, `solid`, `shape`, `textClip`/`text`, `model3d`, `multiCamera`, `celClip`, `limbIk`, `fabrikIk`, `springChain`, `pendulumChain`, `squashStretch`, `motionDriver`, `expandComponentClip`, `resolveAngleViewKey`, `compileAir`/`parseAir`, `random`, `rational` |
| `cinecode/audio` | DSP, mixing & speech analysis | `mixTracks`, `streamMixer`, `prepareTracks`, `encodeWav`, `encodeAudioBuf`, `decodeAudio`, `applyEq`, `compress`, `peakLimiter`, `measureLufs`, `binauralRender`, `foaToStereo`, `reverbIr`, `phonemeCues`, `alignSpeech`, `synthesizeTts` |
| `cinecode/effects` | Visual effects & color grading | `BUILTIN_EFFECTS`, `ANIME_EFFECTS`, `defineEffect`, `bloomEffect`, `chromaKeyEffect`, `colorGradingEffect`, `rgbCurvesEffect`, `gaussianBlurEffect`, `depthOfFieldEffect`, `lutEffect`, `parseCubeLut`, `glitchEffect`, `vignetteEffect`, `kenBurnsEffect` |
| `cinecode/3d` | 3D engine, meshes & exporters | `Model3dRenderer`, `scene3d`, `renderScene3d`, `box3d`, `sphere3d`, `cylinder3d`, `cone3d`, `torus3d`, `plane3d`, `gridMesh`, `icosahedron`, `torusKnot`, `hyperboloidMesh`, `mobiusStrip`, `spirograph`, `voronoiMesh`, `parseGLB`, `parseGLTF`, `exportGlb`, `exportObj`, `extrudeVectorText`, `applySsao`, `rasterizeTriangles` |
| `cinecode/render` | Renderer engine, cameras & text | `render`, `renderFrame`, `renderStill`, `createSession`, `Camera`, `orbitCamera`, `followCamera`, `poseSkeleton`, `drawSkeleton`, `measureClipBounds`, `preflightText`, `registerBundledFonts`, `FontFallbackResolver`, `cycle`, `pingPong`, `oscillate`, `springTo`, `spin` |
| `cinecode/formats` | Containers, presets & exporters | `OUTPUT_PLANS`, `OUTPUT_FORMATS`, `PLATFORM_PRESET_MAP`, `videoArgs`, `encodeGif`, `encodeApng`, `exportSvg`, `hybridPdf`, `multiPdf`, `bundleStoryHtml`, `parseSrt`, `parseVtt`, `parseAss`, `generateThumbnail` |
| `cinecode/config` | Config schema, loader & migrator | `defineConfig`, `loadConfig`, `normalizeConfig`, `validateConfig`, `generateSchema`, `schemaJson`, `collectSchemaFields`, `getDefaultConfig` |
| `cinecode/plugin` | Plugin SDK & discovery | `definePlugin`, `effectPlugin`, `transitionPlugin`, `audioPlugin`, `commandPlugin`, `hook`, `PluginRegistry`, `discoverPlugins`, `scaffoldPlugin` |
| `cinecode/errors` | Error catalog & exit codes | `ErrorCode`, `ErrorMessages`, `FIX_HINTS`, `createError`, `CinecodeError`, `EXIT_CODES`, `exitCodeForError`, `extractCodeFrame` |
| `cinecode/cli` | Programmatic CLI runner | `runCli`, `createProgram`, `runReport`, `EXIT_CODES`, `EXIT_CODE_MEANINGS` |
| `cinecode/cli/main.js` | Executable CLI entry | Same exports plus binary entrypoint guard |
| `cinecode/agent` | Bootloader manager | `upsertAgentBootloader`, `AGENT_BOOTLOADER_BLOCK`, `estimateTokens` |
| `cinecode/loader-preload` | Module preload hook | Side-effect ESM hook for Node `--import cinecode/loader-preload` |
