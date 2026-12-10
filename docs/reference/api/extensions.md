---
id: reference-api-extensions
title: cinecode/extensions
description: API exports for cinecode/extensions.
kind: reference
contract:
  type: api
  target: ./extensions
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/index.md
---

# `cinecode/extensions`

Import from `cinecode/extensions` (32 exported symbol(s)).

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `AudioProcessorExtension` | interface | `AudioProcessorExtension` |
| `BUILTIN_EFFECT_NAMES` | const | `readonly string[]` |
| `BUILTIN_EFFECT_PROCESSORS` | const | `readonly EffectProcessor[]` |
| `BUILTIN_EXTENSION_INVENTORY` | const | `Readonly<{ version: "1"; effects: readonly string[]; tran...` |
| `BUILTIN_TRANSITION_NAMES` | const | `readonly string[]` |
| `BUILTIN_TRANSITION_PROCESSORS` | const | `readonly TransitionProcessor[]` |
| `CodecExtension` | interface | `CodecExtension` |
| `createBuiltinRegistry` | function | `(options?: { readonly log?: boolean; }): ExtensionRegistry` |
| `EXTENSION_REGISTRY_VERSION` | const | `"1"` |
| `ExtensionKind` | type | `ExtensionKind` |
| `ExtensionRegistry` | class | `typeof ExtensionRegistry` |
| `ExtensionSlot` | interface | `ExtensionSlot<T>` |
| `ExtensionSummary` | interface | `ExtensionSummary` |
| `getExtensions` | function | `(): ExtensionRegistry` |
| `listEffects` | function | `(): readonly string[]` |
| `listTransitions` | function | `(): readonly string[]` |
| `MediaSourceExtension` | interface | `MediaSourceExtension` |
| `MediaSourceResolution` | interface | `MediaSourceResolution` |
| `registerAudioProcessor` | function | `(processor: AudioProcessorExtension): void` |
| `registerCodec` | function | `(codec: CodecExtension): void` |
| `registerEffect` | function | `(processor: EffectProcessor): void` |
| `registerMediaResolver` | function | `(resolver: MediaResolver): void` |
| `registerMediaSource` | function | `(source: MediaSourceExtension): void` |
| `registerTransition` | function | `(processor: TransitionProcessor): void` |
| `resolveAudioProcessor` | function | `(name: string): AudioProcessorExtension \| undefined` |
| `resolveCodec` | function | `(name: string): CodecExtension \| undefined` |
| `resolveEffect` | function | `(name: string): EffectProcessor \| undefined` |
| `resolveExtension` | function | `<T>(kind: ExtensionKind, name: string): T \| undefined` |
| `resolveMediaResolver` | function | `(name: string): MediaResolver \| undefined` |
| `resolveMediaSource` | function | `(ref: string): MediaSourceExtension \| undefined` |
| `resolveTransition` | function | `(name: string): TransitionProcessor \| undefined` |
| `setExtensions` | function | `(registry: ExtensionRegistry \| null): void` |
<!-- GENERATED:END -->
