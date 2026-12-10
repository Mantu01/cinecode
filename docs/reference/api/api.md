---
id: reference-api-api
title: cinecode/api
description: API exports for cinecode/api.
kind: reference
contract:
  type: api
  target: ./api
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/index.md
---

# `cinecode/api`

Import from `cinecode/api` (20 exported symbol(s)).

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `createFrameCache` | function | `(options?: FrameCacheOptions): FrameCache` |
| `extractFrame` | function | `(videoPath: string, timestampSeconds: number, options?: F...` |
| `extractFrameRange` | function | `(videoPath: string, startSec: number, endSec: number, fps...` |
| `extractFrames` | function | `(videoPath: string, timestamps: readonly number[], option...` |
| `FrameCache` | class | `typeof FrameCache` |
| `frameCacheKey` | function | `(parts: FrameCacheKeyParts): string` |
| `FrameCacheKeyParts` | interface | `FrameCacheKeyParts` |
| `FrameCacheOptions` | interface | `FrameCacheOptions` |
| `FrameCacheStats` | interface | `FrameCacheStats` |
| `FrameExtractOptions` | interface | `FrameExtractOptions` |
| `FrameOutputFormat` | type | `FrameOutputFormat` |
| `getDefaultFrameCache` | function | `(): FrameCache` |
| `render` | function | `(options: RenderApiOptions): Promise<TypedRenderJob>` |
| `RenderApiArtifact` | interface | `RenderApiArtifact` |
| `RenderApiOptions` | interface | `RenderApiOptions` |
| `RenderApiResult` | interface | `RenderApiResult` |
| `RenderApiSelection` | interface | `RenderApiSelection` |
| `renderSync` | function | `(options: RenderApiOptions): Promise<RenderApiResult>` |
| `resetDefaultFrameCache` | function | `(): void` |
| `TypedRenderJob` | interface | `TypedRenderJob` |
<!-- GENERATED:END -->
