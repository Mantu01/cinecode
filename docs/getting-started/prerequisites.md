---
id: getting-started-prerequisites
title: "Prerequisites & Environment"
description: Runtime requirements, native ESM TypeScript stripping, and isolated project binaries.
kind: guide
contract:
  type: guide
  target: prerequisites
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1000
related:
  - getting-started/project-layout.md
  - architecture/support-matrix.md
  - reference/cli/doctor.md
---

# Prerequisites & Environment

Cinecode is built for modern Node.js ESM runtimes with zero user build configuration. Before creating or rendering a project, verify that your environment satisfies the runtime and binary invariants below.

## Node.js Baseline

- **Minimum Version:** Node.js `>=22.18.0` (verified on Node 22 LTS and Node 24).
- **Guard Behavior:** Older Node.js versions fail immediately at CLI preflight with exit code `78` and error code [`CC7001`](../messages/cc7001.md) before loading any renderer modules.
- **Module Format:** Projects use native ESM (`"type": "module"` in `package.json`).

## Zero-Build TypeScript Contract

Cinecode runs user `.ts` and `.mts` files directly using Node's native type stripping and an internal ESM loader hook. Keep all project TypeScript strictly erasable:

- Allowed: `import type`, `interface`, `type` aliases, parameter/return annotations, `as const` assertions, and generics.
- Forbidden: runtime `enum` declarations, `namespace` blocks with runtime values, parameter properties (`constructor(public x: number)`), and decorators.
- Imports: always include explicit file extensions (`.ts` or `.js`) on relative imports.

## Isolated Binaries and Fonts

To guarantee reproducible renders across machines without global host pollution:

- **FFmpeg / FFprobe:** Cinecode installs and verifies isolated media binaries inside `.cinecode/bin` per project via `cinecode doctor --install-binaries` (or `create-cinecode --install-binaries`). System `PATH` binaries are skipped unless explicitly permitted via `binaries.allowSystemBinaries: true`.
- **Fonts:** Cinecode bundles OFL fonts (`Cinecode Sans`, `JetBrains Mono`, `Space Grotesk`) inside the installed package and loads project fonts configured under `fonts` in `cinecode.config.ts`.
- **Network Privacy:** Cinecode sends zero telemetry. Network requests occur only when explicitly confirmed via `cinecode upgrade --confirm` or `cinecode media download --confirm`.

```bash
node -v
npx cinecode init my-film --ts --install-binaries
cd my-film
npx cinecode doctor --verify-isolation
```
