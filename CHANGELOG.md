# Changelog

All notable changes to the Cinecode monorepo and its packages will be documented in this file.

## [Unreleased]

### Direct-Draw Render Plan

- **Per-clip draw classification:** `renderer/render-plan.ts` classifies each active clip as `direct` or `layer` via `classifyDrawMode` and `planFrameClips`, drawing eligible `solid`, `shape`, `text`, `image`, and `video` clips straight into the frame buffer while preserving layer compositing for blend modes, effects, masks, mattes, active transitions, `group`/`scene` clips, multi-part clips with `opacity < 1`, and same-track `underlying` transition dependencies.
- **Diagnostics and profiler integration:** Added `CINECODE_EXPLAIN_PLAN=1` / `explainPlan` frame diagnostics and `RenderProfile.renderPlan` counts (`direct`, `layer`, and per-reason breakdown).
- **Parity and default flip:** `renderer/__tests__/planner-parity.test.ts` verifies pixel parity within 1 level per channel (at most 0.01% pixels above) across explicit cases and 1,000 seeded random compositions. `render.planner` defaults to `"direct"`, cutting R2 proxy render time from 211.41 ms/frame to 16.49 ms/frame (12.82x speedup).

### Clip Bounds Oracle

- **Per-type clip bounds:** `renderer/bounds/` now measures a device-space bounding box for every `VisualClip` type instead of a hard-coded 100x100 (or 200-wide text) heuristic. Shape, solid, text, image, svg, chroma key, noise, audio visualizer, gradient mesh, data viz, sticker, scene, subtitle and group return a box; video, particle, model3d, multiCamera, meshwarp and text3d return `null` until their content size is known. Boxes are snapped outward to whole pixels to cover antialiased edges.
- **Oracle harness:** `renderer/__tests__/bounds-oracle.test.ts` renders seeded random clips of every type on a transparent 640x360 canvas, reads pixels back, and asserts the actual ink lies inside the measured box within 1 px, reporting per-type tightness medians and unknown counts. 500 cases per type run in the PR suite, 10,000 in the nightly workflow.
- **Incremental path and groups:** `getClipBounds` became `getIncrementalBounds`, which returns `null` when the box is unknown so incremental drawing falls back to the full frame. Group canvases now size to the union of their children's transformed bounds. Stroke margins are applied before the clip transform because canvas strokes scale; shadow, drop shadow and effect margins stay in device space.
- **Effect margin contract:** `EffectDefinition` gained an optional `margin(params)` hook; effects without one make the clip bounds unknown. Per-render unknown counts are exposed as `RenderProfile.boundsMisses`.

### Colour Pipeline

- **Explicit Rec.709 delivery:** Every SDR YUV output now converts RGB frames with `scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int` and writes `bt709` matrix, primaries and transfer tags with `color_range=tv`. ProRes MOV outputs add `+write_colr` so the `colr` atom is stored.
- **Output plan metadata:** `OUTPUT_PLANS` now declares `colorTags` per format (null for RGB formats); `output-formats.md` is generated from it. JPEG stills are documented as full-range sRGB YUV.
- **Diagnostics and tests:** `inspect --artifact` prints a video's colour tags, `doctor` reports the contract in force, and the colour round-trip check covers H.264, H.265, VP9, AV1, ProRes and both alpha formats within one level.

### Resource Correctness & Error Model

- **Bounded frame memory:** Settled chunks no longer retain frame buffers after `onChunk` consumes them; recovery callers that pass no `onChunk` still receive frames. Chunk size is now capped at 32 MB of raw frame bytes before the planner's budget-share rule, instead of a fixed 32/100 frames.
- **Frame failure semantics:** A policy-driven frame failure now aborts with `CC4013` and exit code 1; `CC4003` is reserved for cancellation by signal or timeout. `render.frameErrorPolicy` defaults to `auto`, which aborts `final` and `lossless` renders and strict mode, and substitutes placeholder frames for `draft` and `preview`. This turns previously "successful" final renders with failed frames into failures by design.
- **Listener and permission fixes:** Workers create one cache client per `MessagePort` and dispose it on shutdown, removing `MaxListenersExceededWarning`. Bundled ffmpeg/ffprobe binaries stripped of their execute bit are repaired with `chmod 0o755` at resolution, or reported with the path in the fix hint.
- **Silent fallbacks:** The silent-catch gate now flags catches that only assign or return without throwing or recording a degradation. 3D text extrusion and post-processing effect batching record degradations and skip already-applied effects.

### Visual Correctness

- **Opacity, background, alpha and groups:** Clips now draw at full opacity into their layer and the compositor applies `clip.opacity x track.opacity` once, so a 50% white shape over black reads 128 instead of 32. Composition backgrounds are painted for formats without alpha, non-alpha frames are fully opaque, and group children now respect their position, transform, keyframes and nested opacity. Alpha formats (`png`, `apng`, `webm-alpha`, `prores-alpha`) keep straight-alpha transparency. Authors who compensated with a full-frame backdrop rectangle see no change; authors who relied on the previously faint opacity see a visible change.

### Measurement Harness & Baselines

- **Private `@cinecode/bench` Workspace Package:** Added `bench/` (registered in `pnpm-workspace.yaml`) with 10 deterministic runtime-generated reference scenes (`r1`–`r9`, `s1`) and the `pnpm bench` end-to-end runner (`bench/src/run.ts`), recording wall time, `RenderProfiler` stages, 250 ms RSS series, `external`, CPU time, cache I/O bytes, output size, fps, and soak slope across 3 runs (`median`/`min`/`max`).
- **Budgets, Diagnostic & Quality Tools:** Added `bench/budgets.json` (1.25x baseline thresholds), diagnostic tools (`bench/tools/profile.mjs`, `heap.mjs`, `rss-sampler.mjs`, `readback.mjs`, `direct-vs-layers.mjs`), and `bench/tools/quality.mjs` (SSIM, PSNR, optional VMAF, BT.601/BT.709 colour round trip, gradient banding, circle anti-aliasing, analytic opacity, and passing `--self-test`).
- **CI Workflows, D21 Resolution & Baseline Artifacts:** Added `.github/workflows/bench-smoke.yml` and `.github/workflows/bench-nightly.yml`, committed Windows 11 baseline results (`bench/results/2026-11-30T07-40-39-615Z-win32-x64-node24.json`), documented the reproduced D21 linear memory growth in `plan/status/memory-baseline.md`, and updated `docs/performance.md`.

### Testing Harness & Quality Gates

- **Compiled Test Harness & Full Suite Green:** Added `packages/cinecode/tsconfig.test.json` and `scripts/run-tests.mjs` (`build:test`, `test` scripts with filtering, `--coverage`, `--coverage-floor`, and JUnit output), created `plan/status/test-triage.md`, and resolved all 89 baseline failures across source bugs, stale fixtures, and contracts.
- **Golden-Frame Framework & Seeded PRNG:** Added `packages/cinecode/src/testing/` (`createSeededRng`, `withTempDir`, `requireFfmpeg`, `expectFrameMatchesGolden`), generated the 25-frame lossless 320x180 corpus under `packages/cinecode/golden/` plus 4 explicit deferred P06/P07 placeholders, and added failure-artifact reporting under `dist-test/golden-failures/`.
- **Determinism, File-Size & CI Gates:** Added `scripts/gate/no-nondeterminism.mjs` and `scripts/gate/file-size.mjs` (+ `scripts/gate/file-size-baseline.json`) wired into `scripts/verify.mjs`, enabled `test-suite` in `.github/workflows/ci.yml` across Ubuntu/macOS/Windows with JUnit artifacts and coverage floor enforcement, and updated `AGENTS.md`, `docs/testing.md`, and `docs/final-report.md`.

### Repository Hygiene & CI

- **Ignore Rules & Tracked Sources:** Anchored root-only ignore rules in `.gitignore`, restored `packages/cinecode/src/cli/output/` and `packages/*/templates/*/output/.gitkeep` tracking, and added `scripts/gate/ignored-sources.mjs` to `scripts/verify.mjs`.
- **Dependency & Boundary Enforcement:** Regenerated `pnpm-lock.yaml` (`pnpm@11.1.3`), decoupled `src/media/paths.ts` from `src/cli/output/run-report.ts` via `src/observability/notes.ts`, and added `dependency-cruiser` checks (`pnpm check:boundaries`).
- **Lint, Typecheck & Contract Alignment:** Fixed ESLint and TypeScript issues across workspace packages and updated verification scripts (`scripts/verify.mjs`, `scripts/acceptance-sweep.mjs`) to enforce current v2 contracts and `CCxxxx` error mappings.
- **CI, Line Endings & Governance:** Expanded `.github/workflows/ci.yml` to Node 22.x / 24.x / 26.x across Ubuntu, macOS, and Windows with failure artifact uploads; added `.gitattributes`, `.editorconfig`, `.nvmrc`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`, `.github/pull_request_template.md`, `.github/ISSUE_TEMPLATE/feature_request.md`, `.github/ISSUE_TEMPLATE/config.yml`, `.github/CODEOWNERS`, and `.github/dependabot.yml`.
- **Documentation Accuracy:** Aligned hand-written docs (`README.md`, `packages/cinecode/README.md`, `docs/README.md`, `docs/rules.md`, `docs/stability.md`, `docs/architecture.md`, `docs/performance.md`, `docs/testing.md`, `docs/final-report.md`, `docs/release.md`, `AGENTS.md`) with runtime exit codes, machine envelope `schemaVersion: 1`, `CC1005`/`CC7001`, default entry `./main.ts`, and default `1024` MB memory budget.

## [1.0.0] - 2026-11-19

### Highlights

- **Cinecode Framework (`cinecode`):** Initial stable 1.0.0 release of the local-only code-first media generation framework.
  - Multi-process worker pool rendering with reproducible chunk scheduling.
  - Comprehensive clip model (video, audio, text, image, shape, tts, subtitles).
  - Time, keyframe, and easing animation engines.
  - Fixed 4096-frame chunk audio mixer with limiter and ducking.
  - Unified output planner supporting MP4, WebM, ProRes, MKV, AVI, APNG, GIF, and PDF.
  - Local-only CLI with 30 canonical commands and structured machine JSON envelope (`--json`).
  - Preflight validation engine and doctor health diagnostic system.
  - Interactive read-only preview host with WebSocket live reload.
  - Zero network leakage; strict opt-in network boundaries on `media download` and `upgrade`.
- **Project Scaffolder (`create-cinecode`):** Initial stable 1.0.0 release.
  - Interactive project generator for TypeScript and JavaScript templates.
  - Configurable FPS, resolution, git initialization, and package installation.
