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
  - `scripts/`: Verification scripts, docs generator, and install-gate tests.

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
| **Run Doc Drift Gate** | `node scripts/check-docs.mjs` | Verifies 6 doc gates across `docs/` and `dist/docs/` (zero-drift, coverage, links, budgets, snippets, format). |
| **Regenerate Reference Docs** | `node scripts/generate-docs.mjs` | Regenerates contract-driven `docs/`, schemas/tables, `llms*.txt`, and `dist/docs/`. |
| **Run Full Verification** | `node scripts/verify.mjs` | Runs source bounds, builds, template parity, typechecks, lint, unit tests, gates, docs, and clean-room install. |
| **Direct CLI Execution** | `node packages/cinecode/dist/esm/cli/main.js <cmd>` | Executes compiled Cinecode CLI with Node 22/24. |

---

## 4. Zero-Token Docs Router

Instead of reading entire documents, use this routing table to jump directly to the relevant document:

| If You Need to Know... | Consult This Document | Key Content |
| --- | --- | --- |
| **Master Doc Index** | [`docs/index.md`](docs/index.md) | 3-hop documentation router and agent lookup entry. |
| **Agent Flat Catalog** | [`docs/llms.txt`](docs/llms.txt) | `llms.txt` index with shards [`llms-api.txt`](docs/llms-api.txt) & [`llms-messages.txt`](docs/llms-messages.txt). |
| **Four Roots & Isolation** | [`docs/architecture/four-roots-and-isolation.md`](docs/architecture/four-roots-and-isolation.md) | Four roots, offline isolation, and read-only `cinecode preview` contracts. |
| **CLI Commands, Flags & Options** | [`docs/reference/cli/index.md`](docs/reference/cli/index.md) | All 19 canonical verbs, flags, defaults, and [`docs/command-reference.md`](docs/command-reference.md). |
| **Config Schema & Field Paths** | [`docs/reference/config/index.md`](docs/reference/config/index.md) | Sharded `cinecode.config.ts` schema and [`docs/config-reference.md`](docs/config-reference.md). |
| **Config Normalized Consumers** | [`docs/config-inventory.md`](docs/config-inventory.md) | Maps authoring keys to AST runtime consumers and observable effects. |
| **Asset Manifest Format** | [`docs/reference/schemas/manifest-reference.md`](docs/reference/schemas/manifest-reference.md) | Declaring scenes, timelines, images, and audio in `main.ts`. |
| **Error Codes & Fix Hints** | [`docs/messages/index.md`](docs/messages/index.md) | Catalog of registered `CCxxxx` micro-pages and fix hints. |
| **CLI Exit Codes & JSON Mode** | [`docs/reference/cli/exit-codes.md`](docs/reference/cli/exit-codes.md) | Deterministic exit code table and `--json` envelope rules. |
| **Output Containers & Codecs** | [`docs/architecture/output-formats.md`](docs/architecture/output-formats.md) | Authoritative `OUTPUT_PLANS` rules for video, still, audio, SVG, and PDF. |
| **Runtime & Platform Support** | [`docs/architecture/support-matrix.md`](docs/architecture/support-matrix.md) | Node runtime, OS, FFmpeg 6+, pixel formats, and hardware accelerators. |
| **Determinism & Precedence** | [`docs/architecture/determinism-and-precedence.md`](docs/architecture/determinism-and-precedence.md) | Precedence hierarchy, cache keys, and zero-copy worker transport. |
| **Verification & Test Loop** | [`docs/getting-started/verify-loop.md`](docs/getting-started/verify-loop.md) | Validate, inspect, render stills, preview, compare, and `cinecode test`. |
| **Public API Exports** | [`docs/reference/api/index.md`](docs/reference/api/index.md) | Package export subpaths and generated `.d.ts` symbols. |
| **Schema Migration (v1 to v2)** | [`docs/guides/upgrading/v1-to-v2.md`](docs/guides/upgrading/v1-to-v2.md) | Removed keys, automated migration engine, and replacements. |
