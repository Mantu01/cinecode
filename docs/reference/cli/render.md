---
id: reference-cli-render
title: cinecode render
description: Render timelines or a composition to a video
kind: index
contract:
  type: cli
  target: render
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 800
related:
  - reference/cli/index.md
  - reference/cli/global-options.md
---

# `cinecode render`

Render timelines or a composition to a video

<!-- GENERATED:START id="contract" -->
- **Usage:** `cinecode render`
- **Category / Kind:** product / write (outcome: artifact)
- **Aliases:** none
- **Reads:** cinecode.config.ts, source timelines and assets, .cinecode/cache
- **Writes:** output video file, .cinecode/cache, .cinecode/spool
- **Machine Result Keys:** `rendered`, `failedFrames`, `budget`, `audioPlacements`, `audio`, `presets`, `chunkSize`, `hardwareAcceleration`, `colorManagement`, `alpha`, `audioStats`, `containerVerification`, `explain`, `dryRun`, `variants`, `profile`
<!-- GENERATED:END -->

## Option Shards

<!-- GENERATED:START id="options" -->
- [Options Part 1](./render-options-1.md) (47 flags)
- [Options Part 2](./render-options-2.md) (4 flags)
<!-- GENERATED:END -->

## Example

```bash
cinecode render --config ./cinecode.config.ts
```
