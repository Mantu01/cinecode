---
id: architecture-four-roots
title: "Four Roots & Per-Project Isolation"
description: Non-overlapping project root boundaries and per-project isolation for plugins, binaries, fonts, and spools.
kind: architecture
contract:
  type: architecture
  target: four-roots
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1000
related:
  - getting-started/project-layout.md
  - reference/cli/doctor.md
  - reference/cli/clean.md
---

# Four Roots & Per-Project Isolation

Every Cinecode project enforces strict isolation across filesystem directories, native binaries, fonts, plugins, and temporary spools. No run depends on implicit machine-global state.

## The Four Project Roots

| Root | Default | Access Policy | Purpose |
| --- | --- | --- | --- |
| `sourceDir` | `./src` | Read-only (pipeline never writes) | Authored scenes, timelines, and components |
| `mediaDir` | `./media` | Read-only (symlink-escaped rejected) | Input videos, images, audio, LUTs, 3D assets, fonts |
| `outputDir` | `./output` | Write target | Final rendered videos, stills, SVG, PDF, 3D, and audio |
| `cacheDir` | `.cinecode/cache` | Write target | Frame cache, probe cache, checkpoints, and temp spools |

Validation (`validateProjectRoots`) rejects any configuration where two roots resolve to the same path, nest inside one another, equal the project root, or escape the project root without explicit opt-in (`project.unsafeAllowExternalPaths: true`). Writing outside `outputDir` / `cacheDir` is blocked unless an explicit CLI destination (`--out` or `--dest`) is passed.

## Isolation Invariants & Read-Only Preview

- **Read-Only Preview (`cinecode preview` / `dev --read-only`):** Runs strictly in memory/temp without writing inside the project tree (`0` writes to `src/`, `media/`, `output/`, or `.cinecode/cache/`).
- **Binaries (`.cinecode/bin`):** Resolution checks config overrides -> `.cinecode/bin` -> `CINECODE_*_PATH` env -> platform packages -> optional system `PATH` fallback (warns; disable via `binaries.allowSystemBinaries: false`).
- **Plugins:** Project discovery stops at the project root; parent `node_modules` or global plugin directories are blocked with [`CC8001`](../messages/cc8001.md) / leak diagnostics.
- **Fonts:** Bundled package fonts (`assets/fonts/`) and project `fonts[]` entries isolate glyph shaping; system font fallback requires explicit `render.useSystemFonts: true`.
- **Spools (`.cinecode/spool`):** Large binary frame/audio transfers use bounded project spools swept automatically at preflight and cleaned via `cinecode clean`.
- **Audit Command:** Run `cinecode doctor --verify-isolation --json` to confirm `.cinecode/bin`/package binary provenance (rejects system `PATH` and env overrides).
