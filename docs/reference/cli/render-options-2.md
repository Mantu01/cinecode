---
id: reference-cli-render-options-2
title: cinecode render options (2/2)
description: Render timelines or a composition to a video
kind: reference
contract:
  type: cli
  target: render
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/cli/render.md
---

# `cinecode render` Options (2/2)

<!-- GENERATED:START id="options" -->
| Flags | Group | Default | Description |
| --- | --- | --- | --- |
| `--audio-bitrate <kbps>` | Audio & Color | unset | Audio bitrate in kbps |
| `--color-management <space>` | Audio & Color | unset | Color pipeline space: srgb, linear |
| `--lut <path>` | Audio & Color | unset | Path to a .cube LUT file for color grading |
| `--no-effects` | Audio & Color | unset | Disable all post-processing effects |
| `--effects <names>` | Audio & Color | unset | Comma-separated list of effects to apply |
<!-- GENERATED:END -->
