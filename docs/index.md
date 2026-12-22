# Cinecode Documentation

Framework v1.1.0 · Node `>=22.18.0` · Native ESM & TypeScript type stripping · AIR v1.

Deterministic, code-first framework for video timelines, 2D motion graphics, rigged character animation (`bone`, `rig`, `cel`, `ink`), 3D PBR & multi-angle views (`views`, `cameraAngles`, `model3d`, `multiCamera`, `text3d`), SVG, PDF, HTML stories, and procedural/mixed audio.

## Three-Hop Navigation

1. Scan [`llms.txt`](./llms.txt) or this index (Hop 1).
2. Jump directly to the relevant domain guide or reference leaf (Hop 2), or run `cinecode explain <CCxxxx>`.
3. Follow inline cross-links only for exact CLI flags, config fields, or schemas (Hop 3).

| Domain | Document | Covers |
| --- | --- | --- |
| Quickstart & Roots | [Getting Started](./getting-started.md) | Node runtime, Four Roots, project vs file mode, verify loop |
| Declarative Authoring | [Authoring Guide](./authoring.md) | `compose`, `track`, containers, clip primitives, keyframes, `cinecode:media` |
| 3D, 3-Angle Views & Rigging | [Animation & 3D Guide](./animation-and-3d.md) | `views`, `cameraAngles`, 3-axis 3D transforms, `model3d`, `rig`/`bone`, `cel`, IK & lip-sync |
| Audio, Effects & Plugins | [Audio, Effects & Plugins](./audio-and-effects.md) | Buses, EQ, ducking, LUFS, DSP utils, TTS, 35 effects, 14 transitions, plugins |
| Theme & Color | [Theme & Color](./theme-and-color.md) | `cinecode/theme`, `cinecode/color`, OKLCH gamut mapping, aliases, contrast, `cinecode theme` |
| Architecture & Outputs | [Architecture & Formats](./architecture.md) | Isolation invariants, precedence, 20 `OUTPUT_PLANS`, zero built-in policy, upgrade notes |
| Package Exports | [API Reference](./reference/api.md) | All 16 package export subpaths and key TypeScript APIs |
| CLI Commands & Flags | [CLI Reference](./reference/cli/index.md) | All 20 CLI commands, global flags, exit codes, `--json` envelope |
| CLI `still` Leaf | [cinecode still](./reference/cli/still.md) | Frame extraction options and examples |
| CLI Command Table | [Command Index](./command-reference.md) | Flat summary table across all 20 commands |
| Config Schema | [Config Reference](./config-reference.md) | Full `cinecode.config.ts` field table, types, defaults |
| Config Consumers | [Config Inventory](./config-inventory.md) | Maps every config key to source consumers and removed keys |
| Manifest & AIR | [Manifest & AIR Reference](./manifest-reference.md) | `defineMain` manifest, duration rules, audio beds, time grammar |
| Error Codes | [Error Code Catalog](./messages/index.md) | All `CCxxxx` families, exit codes, and remediation hints |
