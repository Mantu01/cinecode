---
id: architecture-support-matrix
title: "Support Matrix & Limits"
description: Supported operating systems, Node.js versions, colour spaces, hardware encoders, and media safety limits.
kind: architecture
contract:
  type: architecture
  target: support-matrix
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1000
related:
  - getting-started/prerequisites.md
  - architecture/output-formats.md
  - reference/cli/doctor.md
---

# Support Matrix & Limits

Verified runtime platforms, encoder backends, pixel layouts, and resource safety ceilings.

## Runtime & Platform Matrix

| Dimension | Supported Targets | Notes |
| --- | --- | --- |
| **Node.js** | `>=22.18.0` (Node 22 LTS, Node 24) | Older runtimes exit `78` (`CC7001`) |
| **Operating Systems** | Windows x64/arm64, macOS arm64/x64, Linux x64/arm64 | Native `@napi-rs/canvas` prebuilds |
| **FFmpeg / FFprobe** | `>= 6.0` (`ffmpeg`, `ffprobe`) | Capability-probed and SHA-256 verified |
| **Module System** | Native ESM (`"type": "module"`) | Zero-build TypeScript type stripping |
| **Hardware Acceleration** | `nvenc`, `amf`, `qsv`, `videotoolbox`, `vaapi`, `off` | Probe via `cinecode doctor --hardware`; `--strict` rejects software fallback |
| **GPU / 3D Backends** | CPU Software PBR + Studio WebGL2 | Probe via `cinecode doctor --gpu`; deterministic CPU PBR fallback |

## Colour Spaces & Alpha Channels

- **Working Spaces:** `srgb`, `linear-srgb`, `rec709`, `acescg`.
- **Output Spaces:** `srgb`, `rec709`, `display-p3`, `rec2020`.
- **Alpha-Capable Formats:** `webm-alpha` (`vp9`, `yuva420p`), `prores-alpha` (`prores`, `yuva444p10le`), `apng`, `png`, `png-sequence`, `webp`, `avif`, and `svg`. Requesting `--alpha` on `mp4` or `jpg` fails cleanly at preflight with [`CC1008`](../messages/cc1008.md).

## Default Media Safety Limits

| Limit | Default | Config Key |
| --- | --- | --- |
| Maximum raster image pixels | `100,000,000` (100 MP) | `mediaLimits.maxImagePixels` |
| Maximum SVG input bytes | `2,097,152` (2 MiB) | `mediaLimits.maxSvgBytes` |
| Maximum SVG DOM nodes | `10,000` | `mediaLimits.maxSvgNodes` |
| Media decode / probe timeout | `30,000` ms | `mediaLimits.decodeTimeoutMs` |
| Minimum render memory budget | `16` MB (`1GB` default) | `render.memoryBudget` |
