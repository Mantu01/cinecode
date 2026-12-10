---
id: reference-api-core-random
title: cinecode/core/random
description: API exports for cinecode/core/random.
kind: reference
contract:
  type: api
  target: ./core/random
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/index.md
---

# `cinecode/core/random`

Import from `cinecode/core/random` (13 exported symbol(s)).

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `configureSeedManager` | function | `(rootSeed: number): SeedManager` |
| `createSeedManager` | function | `(rootSeed?: number): SeedManager` |
| `DEFAULT_ROOT_SEED` | const | `42` |
| `deriveSeed` | function | `(rootSeed: number, parts: readonly SeedComponent[]): number` |
| `getDefaultSeedManager` | function | `(): SeedManager` |
| `hashSeedComponent` | function | `(component: SeedComponent): number` |
| `noise1d` | function | `(seed: number, t: number): number` |
| `noise2d` | function | `(seed: number, x: number, y: number): number` |
| `random` | function | `(seed: number): SeededRandom` |
| `resetSeedManager` | function | `(): void` |
| `SeedComponent` | type | `SeedComponent` |
| `SeededRandom` | type | `SeededRandom` |
| `SeedManager` | class | `typeof SeedManager` |
<!-- GENERATED:END -->
