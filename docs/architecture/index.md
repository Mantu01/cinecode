---
id: architecture-index
title: "Architecture & Invariants"
description: Core isolation boundaries, deterministic precedence, output matrix, and runtime support.
kind: index
contract:
  type: architecture
  target: architecture
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 800
related:
  - architecture/four-roots-and-isolation.md
  - architecture/determinism-and-precedence.md
  - architecture/output-formats.md
  - architecture/platform-presets.md
  - architecture/support-matrix.md
---

# Architecture & Invariants

Architectural guarantees enforced at preflight, compilation, rendering, and verification.

## Core Documents

- [Four Roots & Per-Project Isolation](./four-roots-and-isolation.md) — Strict filesystem, binary, font, plugin, and spool containment.
- [Determinism & Parameter Precedence](./determinism-and-precedence.md) — Seeded PRNG, frame worker purity, and `CLI -> Config -> Selection -> Preset -> Defaults`.
- [Output Formats & Containers](./output-formats.md) — Complete `OUTPUT_PLANS` codec, alpha, audio, and colour tag matrix.
- [Platform Delivery Presets](./platform-presets.md) — Canonical `PLATFORM_PRESETS` dimensions, FPS, and bitrate defaults.
- [Support Matrix](./support-matrix.md) — Supported OSes, Node.js baseline, pixel formats, and hardware encoders.
