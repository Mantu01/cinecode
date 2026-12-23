# CLI Command Reference

All 20 CLI commands emit clean human diagnostics on `stderr`, or **one valid JSON envelope** on `stdout` when `--json` is passed.

## Global Options

| Flag | Description |
| --- | --- |
| `--root <dir>` | Project root directory |
| `--config <path>` | Config file path |
| `--json` | Emit one machine-readable JSON envelope on `stdout` |
| `--no-color` | Disable coloured output |
| `-v, --verbose` | Verbose diagnostics and full docs on `explain` |
| `--quiet` | Suppress progress and info output |
| `--log-level <level>` | `silent`, `error`, `warn`, `info`, `debug` |
| `--events [path]` | Stream NDJSON progress events to `stderr` or file |
| `--set <path=value>` | Override any config key (repeatable) |
| `--licence` | Show licence identifier and exit |

## Exit Codes

| Code | Name | Meaning |
| --- | --- | --- |
| `0` | `success` | Command completed cleanly |
| `1` | `runtime` | Render, mux, audio, or unexpected failure (`CC4xxx`, `CC5xxx`, `CC9xxx`) |
| `2` | `usage` | Invalid command, arguments, or flags (`CC0001`, `CC1014`) |
| `3` | `validation` | Config, AIR, media, authoring, or plugin failure (`CC1xxx`, `CC2xxx`, `CC3xxx`, `CC8xxx`) |
| `4` | `environment` | Missing binary, network opt-in required, or permissions (`CC6xxx`, `CC7xxx`) |
| `78` | `unsupportedRuntime` | Node.js below `22.18.0` (`CC7001`) |
| `130` | `cancelled` | Operation interrupted (`CC4003`) |

## Commands Summary

| Command | Purpose & Key Flags |
| --- | --- |
| `dev` | HMR studio server (`--file`, `--port`, `--host`, `--effects`, `--preview`, `--read-only`, `--no-hmr`, `--allow-network`) |
| `preview` | Read-only live studio (`0` project disk writes; `--file`, `--port`, `--host`, `--effects`) |
| `render` | Encode video/animation/sequence/audio (`--file`, `--timeline`, `--scene`, `--all`, `--out`, `--frames`, `--format`, `--quality`, `--codec`, `--crf`, `--bitrate`, `--alpha`, `--two-pass`, `--list`, `--concurrency`, `--chunk-size`, `--hardware-acceleration`, `--memory-budget`, `--no-cache`, `--fresh`, `--resume`, `--overwrite`, `--seed`, `--deterministic`, `--strict`, `--dry-run`, `--explain`, `--profile`) |
| [`still`](./still.md) | Render single frame (`--frame`, `--time`, `--format png\|jpg\|webp\|avif\|svg\|pdf`, `--transparent`, `--out`) |
| `export` | Export artifact (`--target glb\|gltf\|obj\|svg\|pdf\|wav\|mp3\|flac\|html\|json`, `--out`, `--embed-assets`, `--optimize`, `--pages`, `--dpi`) |
| `validate` (alias `check`) | Validate config, manifest, media, fonts & determinism (`--mode all\|authoring-only\|media\|fonts`, `--strict`, `--fix`) |
| `clean` | Remove cache/temp/output (`--cache`, `--tmp`, `--output`, `--all`, `--prune`, `--prune-stale-days`, `--yes`, `--dry-run`) |
| `init` (alias `create`) | Scaffold project (`-t, --template starter\|video\|3d\|graphic\|audio\|pdf\|anime\|typescript\|javascript`, `--ts`, `--js`, `--fps`, `--resolution`, `--pm`, `--skip-install`, `--dry-run`) |
| `doctor` (alias `health`) | Environment & isolation diagnostics (`--fix`, `--install-binaries`, `--verify-isolation`, `--strict`, `--hardware`, `--gpu`) |
| `inspect` | Inspect resolved timeline (`--file`, `--frame`, `--time`, `--deep`, `--format dot\|mermaid\|ascii`, `--depth`, `--artifact`) |
| `test` | Golden frame & snapshot testing (`--frames`, `--seed`, `--golden-dir`, `--update-snapshots`, `--max-diff`, `--max-level-diff`, `--report-html`) |
| `plugin` | List, scaffold, or verify project plugins (`list`, `init <name> --type ...`, `--verify`) |
| `theme` | List, show, diff, or check theme tokens (`list`, `show [look]`, `diff [from] [to]`, `check`, `--look`, `--strict`) |
| `media` (aliases `media:list`, `media:download`) | Manage project media (`list`, `search`, `inspect <name>`, `download`, `--missing`, `--type`, `--confirm`) |
| `compare` | Pixel or semantic diff between two compositions (`<file-a> <file-b>`, `--frames`, `--fail-on-difference`) |
| `upgrade` (hidden) | Atomic `schemaVersion: 1 -> 2` config migration (`--write`, `--dry-run`, `--confirm`) |
| `schema` | Print Draft-07 JSON Schema (`cinecode schema config\|air`) |
| `explain` | Offline error & doc lookup (`cinecode explain <CCxxxx\|topic>`, `--list`, `--verbose`) |
| `completion` | Generate shell completion (`bash`, `zsh`, `fish`, `powershell`) |
| `license` (alias `licence`) | Display SPDX MIT license summary |
