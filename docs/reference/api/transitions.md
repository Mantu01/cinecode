---
id: reference-api-transitions
title: cinecode/transitions
description: API exports for cinecode/transitions.
kind: reference
contract:
  type: api
  target: ./transitions
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/index.md
---

# `cinecode/transitions`

Import from `cinecode/transitions` (39 exported symbol(s)).

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `BUILTIN_TRANSITION_NAMES` | const | `readonly string[]` |
| `BUILTIN_TRANSITIONS` | const | `TransitionProcessor[]` |
| `createSoftMaskedCanvas` | function | `(source: Canvas, width: number, height: number, paintMask...` |
| `crossfade` | function | `(ctx: SKRSContext2D, context: TransitionContext): void` |
| `curveWipe` | function | `(ctx: SKRSContext2D, context: TransitionContext, curveAmo...` |
| `curveWipeTransition` | const | `TransitionProcessor` |
| `defineTransition` | function | `(def: TransitionDefinition): TransitionProcessor` |
| `DiagonalDirection` | type | `DiagonalDirection` |
| `diagonalWipe` | function | `(ctx: SKRSContext2D, context: TransitionContext, directio...` |
| `diagonalWipeTransition` | const | `TransitionProcessor` |
| `dissolveByImage` | function | `(ctx: SKRSContext2D, context: TransitionContext, options?...` |
| `DissolveOptions` | interface | `DissolveOptions` |
| `dissolveTransition` | const | `TransitionProcessor` |
| `fadeToBlack` | function | `(ctx: SKRSContext2D, context: TransitionContext): void` |
| `fadeToColor` | function | `(ctx: SKRSContext2D, context: TransitionContext, color?: ...` |
| `fadeToWhite` | function | `(ctx: SKRSContext2D, context: TransitionContext): void` |
| `fadeToWhiteTransition` | const | `TransitionProcessor` |
| `fadeTransition` | const | `TransitionProcessor` |
| `iris` | function | `(ctx: SKRSContext2D, context: TransitionContext, softness...` |
| `irisClose` | function | `(ctx: SKRSContext2D, context: TransitionContext, options?...` |
| `irisCloseTransition` | const | `TransitionProcessor` |
| `irisOpen` | function | `(ctx: SKRSContext2D, context: TransitionContext, options?...` |
| `irisOpenTransition` | const | `TransitionProcessor` |
| `IrisOptions` | interface | `IrisOptions` |
| `IrisShape` | type | `IrisShape` |
| `push` | function | `(ctx: SKRSContext2D, context: TransitionContext, directio...` |
| `resolveTransitionParams` | function | `(specs: Readonly<Record<string, TransitionParamSpec>> \| u...` |
| `slide` | function | `(ctx: SKRSContext2D, context: TransitionContext, directio...` |
| `SpinDirection` | type | `SpinDirection` |
| `spinTransition` | function | `(ctx: SKRSContext2D, context: TransitionContext, duration...` |
| `spinTransitionProcessor` | const | `TransitionProcessor` |
| `TransitionApplyContext` | interface | `TransitionApplyContext` |
| `TransitionContext` | interface | `TransitionContext` |
| `TransitionDefinition` | interface | `TransitionDefinition` |
| `TransitionParamSpec` | interface | `TransitionParamSpec` |
| `TransitionProcessor` | interface | `TransitionProcessor` |
| `wipe` | function | `(ctx: SKRSContext2D, context: TransitionContext, directio...` |
| `ZoomDirection` | type | `ZoomDirection` |
| `zoomTransition` | function | `(ctx: SKRSContext2D, context: TransitionContext, directio...` |
| `zoomTransitionProcessor` | const | `TransitionProcessor` |
<!-- GENERATED:END -->
