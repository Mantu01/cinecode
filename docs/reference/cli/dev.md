---
id: reference-cli-dev
title: cinecode dev
description: Start the dev server with HMR and live preview
kind: reference
contract:
  type: cli
  target: dev
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/cli/index.md
  - reference/cli/global-options.md
---

# `cinecode dev`

Start the dev server with HMR and live preview

<!-- GENERATED:START id="contract" -->
- **Usage:** `cinecode dev`
- **Category / Kind:** product / read (outcome: none)
- **Aliases:** none
- **Reads:** cinecode.config.ts, source timelines and assets
- **Writes:** .cinecode/cache, .cinecode/spool
- **Machine Result Keys:** `port`, `host`, `url`, `pid`
<!-- GENERATED:END -->

## Options

<!-- GENERATED:START id="options" -->
| Flags | Group | Default | Description |
| --- | --- | --- | --- |
| `--file <path>` | Target | unset | Standalone composition file (file mode) |
| `-c, --composition <name>` | Target | unset | Composition name (requires --file) |
| `--timeline <id>` | Target | unset | Timeline id from main.ts |
| `--scene <id>` | Target | unset | Scene id from main.ts |
| `--effects <mode>` | Audio & Color | `"auto"` | Preview effects mode: auto, full, fast, off |
| `-p, --port <number>` | Server & Studio | `3000` | Port to listen on |
| `--host <host>` | Server & Studio | `"127.0.0.1"` | Host to bind |
| `--open` | Server & Studio | `false` | Open the preview in the browser |
| `--allow-network` | Server & Studio | `false` | Allow binding beyond loopback (warns) |
| `--no-hmr` | Server & Studio | `false` | Disable the HMR socket push |
| `--preview` | Server & Studio | `false` | Start in read-only preview mode |
| `--read-only` | Server & Studio | `false` | Disable all disk writes inside the project tree |
| `--readonly` | Server & Studio | `false` | Alias for --read-only |
<!-- GENERATED:END -->

## Example

```bash
cinecode dev --config ./cinecode.config.ts
```
