---
id: reference-cli-preview
title: cinecode preview
description: Start the read-only live preview server
kind: reference
contract:
  type: cli
  target: preview
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/cli/index.md
  - reference/cli/global-options.md
---

# `cinecode preview`

Start the read-only live preview server

<!-- GENERATED:START id="contract" -->
- **Usage:** `cinecode preview`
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
<!-- GENERATED:END -->

## Example

```bash
cinecode preview --config ./cinecode.config.ts
```
