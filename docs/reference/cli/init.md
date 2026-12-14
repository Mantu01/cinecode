---
id: reference-cli-init
title: cinecode init
description: Scaffold a new Cinecode project
kind: reference
contract:
  type: cli
  target: init
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/cli/index.md
  - reference/cli/global-options.md
---

# `cinecode init`

Scaffold a new Cinecode project

<!-- GENERATED:START id="contract" -->
- **Usage:** `cinecode init [target-dir]`
- **Category / Kind:** product / write (outcome: artifact)
- **Aliases:** `create`
- **Reads:** target directory
- **Writes:** project files, cinecode.config.ts, package.json
- **Machine Result Keys:** `created`, `directory`, `path`, `dryRun`, `template`, `name`, `pm`, `installedBinaries`, `files`, `configValid`, `manifestValid`, `entryInsideProject`, `sourceDirExists`, `mediaDirExists`, `gitignoreExists`, `gitWarning`, `verificationErrors`
<!-- GENERATED:END -->

## Options

<!-- GENERATED:START id="options" -->
| Flags | Group | Default | Description |
| --- | --- | --- | --- |
| `-t, --template <name>` | Target | unset | Project template preset: starter, video, 3d, graphic, audio, pdf, typescript,... |
| `-n, --name <name>` | Target | unset | Project name |
| `--ts` | Format & Encoding | unset | Use TypeScript |
| `--js` | Format & Encoding | unset | Use JavaScript |
| `--fps <number>` | Format & Encoding | `30` | Frames per second |
| `--resolution <preset\|WxH>` | Format & Encoding | `"1920x1080"` | Resolution preset or WxH |
| `--pm <pm>` | Execution & Cache | unset | Package manager: pnpm, npm, yarn, bun |
| `--install-binaries` | Execution & Cache | `false` | Install verified binaries into .cinecode/bin after scaffold |
| `-y, --yes` | Execution & Cache | `false` | Skip interactive questionnaire and use defaults |
| `--no-git` | Execution & Cache | `false` | Skip git initialization |
| `--skip-install` | Execution & Cache | `false` | Skip dependency installation |
| `--force` | Execution & Cache | `false` | Proceed even if directory is not empty |
| `--dry-run` | Execution & Cache | `false` | Print plan without writing files |
| `--allow-npx` | Execution & Cache | `false` | Allow npx fallback download when create-cinecode is unavailable locally |
<!-- GENERATED:END -->

## Example

```bash
cinecode init my-film
```
