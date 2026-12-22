<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->

---

# Cinecode Agent Operating Manual

> **Purpose:** This document is the fast-start orientation guide for AI agents working in this repository. It provides high-signal, token-efficient routing to every subsystem, codebase rule, and verified command.

---

## 1. Quick Orientation

- **Product:** Cinecode is a deterministic, code-first video rendering framework written in TypeScript.
- **Runtime:** Node.js `>=22.18.0` with native ESM and native type stripping.
- **Monorepo Structure:**
  - `packages/cinecode`: Core framework, CLI (`cinecode`), render engine, audio mixer, preview server.
  - `packages/create-cinecode`: Project scaffolder CLI (`create-cinecode`) and project templates.
  - `docs/`: Canonical specifications, reference tables, and architectural rules.
  - `scripts/`: Verification scripts, doc parity checks, and install-gate tests.

---

## 2. Strict Repository Invariants

Every agent modifying code or documentation in this repository must uphold these rules:

1. **File Size Budget:** Every TypeScript file in `packages/cinecode/src` and `packages/create-cinecode/src` must remain strictly **under 400 lines**.
2. **TypeScript & Comments:** Erasable TypeScript only (no runtime enums or decorators; explicit `.ts`/`.js` imports). Minimal comments: TSDoc is allowed on exported public API symbols (D18); elsewhere only single-line `// Note: ...` for non-obvious logic.
3. **The Four Roots:** User projects strictly isolate `sourceDir` (`src/`), `mediaDir` (`media/`), `outputDir` (`output/`), and `cacheDir` (`.cinecode/cache/`). The pipeline never reads outside source/media or writes outside output/cache.
4. **Machine Mode & Stream Separation:** When `--json` is passed, `stdout` must output **exactly one** valid JSON envelope. All human progress, warnings, and diagnostic logs write strictly to `stderr`.
5. **Coded Errors:** Every error carries a unique `CCxxxx` error code (from [`docs/messages/index.md`](docs/messages/index.md)), descriptive reason, and actionable `fixHint`. Never fabricate phantom files.
6. **Zero Git Operations:** Do not run `git commit`, `git push`, `git checkout -b`, or `git tag` unless explicitly commanded by the user.
7. **Testing & Deterministic Coverage:** Behaviour changes require tests. Each package keeps its own suite in `packages/<name>/tests/` (`unit/`, `integration/`, `golden/`, `helpers/`, `fixtures/`), run deterministically and offline against the built `dist/esm` output, and clean up temporary directories.

---

## 3. Essential Commands Cheat Sheet

| Task | Command | Notes |
| --- | --- | --- |
| **Build Core Package** | `npm --prefix packages/cinecode run build` | Builds ESM scripts and type declarations in `dist/`. |
| **Run Doc Parity Gate** | `node scripts/check-docs.mjs` | Verifies `docs/` <-> `dist/docs/` sync, links, contracts, token budgets, and TS snippets. |
| **Run Full Verification** | `node scripts/verify.mjs` | Runs source bounds, builds, template parity, typechecks, lint, unit tests, gates, docs, and clean-room install. |
| **Direct CLI Execution** | `node packages/cinecode/dist/esm/cli/main.js <cmd>` | Executes compiled Cinecode CLI with Node 22/24. |

---

## 4. Zero-Token Docs Router

Instead of reading entire documents, use this routing table to jump directly to the relevant document:

| If You Need to Know... | Consult This Document | Key Content |
| --- | --- | --- |
| **Master Doc Index** | [`docs/index.md`](docs/index.md) | 3-hop documentation router and agent lookup entry. |
| **Agent Flat Catalog** | [`docs/llms.txt`](docs/llms.txt) | `llms.txt` flat semantic index across guides, CLI, API, and diagnostics. |
| **Quickstart & Four Roots** | [`docs/getting-started.md`](docs/getting-started.md) | Node runtime, Four Roots isolation, project vs file mode, and verify loop. |
| **Authoring & Clips** | [`docs/authoring.md`](docs/authoring.md) | `compose`, `track`, containers, clip primitives, keyframes, and `cinecode:media`. |
| **3D, 3-Angle & Rigging** | [`docs/animation-and-3d.md`](docs/animation-and-3d.md) | Native 3-angle `views` & `cameraAngles`, 3D transforms, `model3d`, rigs/IK, `cel`, lip-sync. |
| **Audio, Effects & Plugins** | [`docs/audio-and-effects.md`](docs/audio-and-effects.md) | Audio buses, EQ/ducking/LUFS, TTS, 35 effects, 14 transitions, and plugins. |
| **Architecture & Outputs** | [`docs/architecture.md`](docs/architecture.md) | Isolation, 5-layer precedence, 20 `OUTPUT_PLANS`, 15 presets, limits, and `v1` -> `v2` upgrade. |
| **Theme & Color** | [`docs/theme-and-color.md`](docs/theme-and-color.md) | `defineTheme`, OKLCH color system, contrast checks, and `cinecode theme` CLI. |
| **Public API Exports** | [`docs/reference/api.md`](docs/reference/api.md) | All 16 package export subpaths and core TypeScript APIs. |
| **CLI Commands & Flags** | [`docs/reference/cli/index.md`](docs/reference/cli/index.md) | All 20 canonical verbs, global flags, exit codes, JSON envelopes, and [`docs/command-reference.md`](docs/command-reference.md). |
| **Config Schema & Defaults** | [`docs/config-reference.md`](docs/config-reference.md) | Full `cinecode.config.ts` schema table, defaults, and constraints. |
| **Config Normalized Consumers** | [`docs/config-inventory.md`](docs/config-inventory.md) | Maps authoring keys to runtime source consumers and removed keys. |
| **Asset Manifest & AIR** | [`docs/manifest-reference.md`](docs/manifest-reference.md) | Declaring scenes, timelines, images, and audio in `main.ts`, plus AIR v1. |
| **Error Codes & Fix Hints** | [`docs/messages/index.md`](docs/messages/index.md) | Complete catalog of `CCxxxx` error codes, exit codes, and fix hints. |
