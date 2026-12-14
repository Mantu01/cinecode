---
id: reference-api-media-2
title: cinecode/media (2/2)
description: API exports shard 2 for cinecode/media.
kind: reference
contract:
  type: api
  target: ./media
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/media.md
---

# `cinecode/media` (Part 2/2)

Shard 2 of 2 for `cinecode/media`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `MediaCache` | class | `typeof MediaCache` |
| `MediaCatalog` | class | `typeof MediaCatalog` |
| `MediaFileType` | type | `MediaFileType` |
| `MediaIndex` | class | `typeof MediaIndex` |
| `MediaIndexEntry` | interface | `MediaIndexEntry` |
| `MediaIndexOptions` | interface | `MediaIndexOptions` |
| `MediaMetadata` | interface | `MediaMetadata` |
| `MediaProbe` | interface | `MediaProbe` |
| `MediaReferenceState` | type | `MediaReferenceState` |
| `MediaResolutionError` | interface | `MediaResolutionError` |
| `MediaResolutionErrorImpl` | class | `typeof MediaResolutionErrorImpl` |
| `MediaResolutionOptions` | interface | `MediaResolutionOptions` |
| `MediaResolver` | interface | `MediaResolver` |
| `MediaSourceInfo` | interface | `MediaSourceInfo` |
| `normalizeMediaCodec` | function | `(codec: string \| undefined): string \| undefined` |
| `preprocessVideo` | function | `(src: string, options: VideoEditOptions, cacheDir: string...` |
| `ProbeColorTags` | interface | `ProbeColorTags` |
| `probeMediaFile` | function | `(filePath: string, timeoutMs?: number): Promise<ProbeResult>` |
| `ProbeResult` | interface | `ProbeResult` |
| `recordFramesDecoded` | function | `(count: number, bytes: number): void` |
| `recordFramesFromCache` | function | `(count?: number, bytes?: number): void` |
| `recordProcessSpawn` | function | `(): void` |
| `resetInstrumentationCounters` | function | `(): void` |
| `ResolveContext` | interface | `ResolveContext` |
| `ResolvedMedia` | interface | `ResolvedMedia` |
| `resolveMediaFilePath` | function | `(ref: string, rootDir: string, config: Partial<CinecodeCo...` |
| `resolveOutputPath` | function | `(projectRoot: string, outputPath: string): string` |
| `resolveProjectReadPath` | function | `(ref: string, rootDir: string, options?: { readonly media...` |
| `ResolverChain` | class | `typeof ResolverChain` |
| `resolveRealPathOrAncestor` | function | `(filePath: string): string` |
| `ResolverFetchOptions` | interface | `ResolverFetchOptions` |
| `ResolverOptions` | interface | `ResolverOptions` |
| `setMediaResolverChain` | function | `(chain: ResolverChain \| null): void` |
| `SharedDecodeService` | interface | `SharedDecodeService` |
| `SharedDecodeServiceOptions` | interface | `SharedDecodeServiceOptions` |
| `shouldShowConformWarning` | function | `(sourceInfo: MediaSourceInfo, compositionInfo: Compositio...` |
| `SpeedParams` | interface | `SpeedParams` |
| `toArrayBuffer` | function | `(buffer: Buffer): ArrayBuffer` |
| `toPosixPath` | function | `(filePath: string): string` |
| `toPosixRelative` | function | `(from: string, to: string): string` |
| `TrimParams` | interface | `TrimParams` |
| `VideoEditOptions` | interface | `VideoEditOptions` |
<!-- GENERATED:END -->
