---
id: reference-cli-doctor
title: cinecode doctor
description: Run environment and project health checks
kind: reference
contract:
  type: cli
  target: doctor
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/cli/index.md
  - reference/cli/global-options.md
---

# `cinecode doctor`

Run environment and project health checks

<!-- GENERATED:START id="contract" -->
- **Usage:** `cinecode doctor`
- **Category / Kind:** product / read (outcome: report)
- **Aliases:** `health`
- **Reads:** system environment, ffmpeg binary, node binary, cinecode.config.ts
- **Writes:** .gitignore (with --fix), .cinecode/cache (with --fix)
- **Machine Result Keys:** `passed`, `healthy`, `isProject`, `privacy`, `sections`, `checks`, `notes`, `system`, `ffmpeg`, `node`, `workers`, `diskSpace`, `gpu`, `gpuProbe`, `hardwareProbe`, `issues`, `fix`, `isolationStatus`, `installedBinaries`
<!-- GENERATED:END -->

## Options

<!-- GENERATED:START id="options" -->
| Flags | Group | Default | Description |
| --- | --- | --- | --- |
| `--fix` | Execution & Cache | `false` | Auto-fix issues where possible |
| `--install-binaries` | Execution & Cache | `false` | Install verified binaries into .cinecode/bin |
| `--verify-isolation` | Execution & Cache | `false` | Verify strict per-project isolation boundaries |
| `--strict` | Execution & Cache | `false` | Exit non-zero when any issue is detected |
| `--cache <dir>` | Target | unset | Cache directory to inspect |
| `--hardware` | Execution & Cache | `false` | Probe all hardware video encoders and print results |
| `--gpu` | Execution & Cache | `false` | Probe Vulkan, Metal, and D3D12 GPU adapters and print results |
<!-- GENERATED:END -->

## Example

```bash
cinecode doctor --fix
```
