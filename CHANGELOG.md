# Changelog

All notable changes to the Cinecode monorepo and its packages will be documented in this file.

## [Unreleased]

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
