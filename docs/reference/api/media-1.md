---
id: reference-api-media-1
title: cinecode/media (1/2)
description: API exports shard 1 for cinecode/media.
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

# `cinecode/media` (Part 1/2)

Shard 1 of 2 for `cinecode/media`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `addMediaResolverToChain` | function | `(resolver: MediaResolver): void` |
| `assertOutputFormat` | function | `(format: string, kind: FormatKind): void` |
| `assertPathInsideRoot` | function | `(rootDir: string, targetPath: string, key?: string): string` |
| `CachedAudioResult` | interface | `CachedAudioResult` |
| `CacheEntry` | interface | `CacheEntry<T>` |
| `calculateClipDuration` | function | `(sourceInfo: MediaSourceInfo, compositionInfo: Compositio...` |
| `calculateSourceFrame` | function | `(compositionFrame: number, sourceInfo: MediaSourceInfo, c...` |
| `canonicalPathIdentity` | function | `(filePath: string, statInfo?: { readonly mtimeMs?: number...` |
| `CompositionInfo` | interface | `CompositionInfo` |
| `ConformedFrame` | interface | `ConformedFrame` |
| `ConformParams` | interface | `ConformParams` |
| `createMediaCache` | function | `(cacheDir: string): MediaCache` |
| `createMediaResolver` | function | `(options: ResolverOptions): MediaCatalog` |
| `createSharedDecodeService` | function | `(options: SharedDecodeServiceOptions): SharedDecodeService` |
| `DecodedFrame` | interface | `DecodedFrame` |
| `DecodeServiceStats` | interface | `DecodeServiceStats` |
| `DefaultSharedDecodeService` | class | `typeof DefaultSharedDecodeService` |
| `ExtractedFrame` | interface | `ExtractedFrame` |
| `extractFrameByIndex` | function | `(filePath: string, frameIndex: number, options: FrameExtr...` |
| `extractFramesByIndex` | function | `(filePath: string, startFrame: number, count: number, opt...` |
| `extractFramesInMemory` | function | `(filePath: string, startFrame: number, count: number, res...` |
| `FileSystemMediaResolver` | class | `typeof FileSystemMediaResolver` |
| `findFormatSupport` | function | `(format: string, kind?: FormatKind): FormatSupport \| unde...` |
| `formatCapabilityReport` | function | `(): FormatCapabilityReport` |
| `FormatCapabilityReport` | interface | `FormatCapabilityReport` |
| `FormatKind` | type | `FormatKind` |
| `formatsReferenceMarkdown` | function | `(): string` |
| `FormatStatus` | type | `FormatStatus` |
| `FormatSupport` | interface | `FormatSupport` |
| `formatSupportIssues` | function | `(): string[]` |
| `FrameCacheKeyOptions` | interface | `FrameCacheKeyOptions` |
| `FrameExtractorOptions` | interface | `FrameExtractorOptions` |
| `FramingParams` | interface | `FramingParams` |
| `getConformReport` | function | `(sourceInfo: MediaSourceInfo, compositionInfo: Compositio...` |
| `getEffectiveSourceFrames` | function | `(sourceInfo: MediaSourceInfo, params: ConformParams): number` |
| `getExtendedMediaType` | function | `(filePath: string): MediaFileType` |
| `getFramingTransform` | function | `(sourceWidth: number, sourceHeight: number, compWidth: nu...` |
| `getInstrumentationCounters` | function | `(): Readonly<InstrumentationCounters>` |
| `getMediaResolverChain` | function | `(): ResolverChain` |
| `getMediaType` | function | `(filePath: string): "video" \| "image" \| "audio" \| "unknown"` |
| `getVideoResolution` | function | `(filePath: string): Promise<{ width: number; height: numb...` |
| `inspectMedia` | function | `(filePath: string, options: InspectorOptions): Promise<Me...` |
| `InspectorOptions` | interface | `InspectorOptions` |
| `InstrumentationCounters` | interface | `InstrumentationCounters` |
| `isAudioExtension` | function | `(ext: string): boolean` |
| `isFormatSupported` | function | `(format: string, kind: FormatKind, direction?: "output" \|...` |
| `isImageExtension` | function | `(ext: string): boolean` |
| `isPathInside` | function | `(parent: string, child: string): boolean` |
| `isSupportedAudioExtension` | function | `(ext: string): boolean` |
| `isSupportedFontExtension` | function | `(ext: string): boolean` |
| `isSupportedImageExtension` | function | `(ext: string): boolean` |
| `isSupportedLutExtension` | function | `(ext: string): boolean` |
| `isSupportedVideoExtension` | function | `(ext: string): boolean` |
| `isUnsafeWindowsPath` | function | `(filePath: string): boolean` |
| `isVideoExtension` | function | `(ext: string): boolean` |
| `listFormatSupport` | function | `(kind?: FormatKind, status?: FormatStatus): readonly Form...` |
| `mapCompositionFrameToSource` | function | `(compositionFrame: number, sourceInfo: MediaSourceInfo, c...` |
<!-- GENERATED:END -->
