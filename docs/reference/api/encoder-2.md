---
id: reference-api-encoder-2
title: cinecode/encoder (2/2)
description: API exports shard 2 for cinecode/encoder.
kind: reference
contract:
  type: api
  target: ./encoder
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/encoder.md
---

# `cinecode/encoder` (Part 2/2)

Shard 2 of 2 for `cinecode/encoder`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `ResolvedContentType` | type | `ResolvedContentType` |
| `scoreFrame` | function | `(frame: Buffer, previous?: Buffer): Promise<FrameScore>` |
| `selectThumbnailFrame` | function | `(composition: Composition, options?: ThumbnailOptions): P...` |
| `SplitOptions` | interface | `SplitOptions` |
| `SplitSegment` | interface | `SplitSegment` |
| `splitVideo` | function | `(inputPath: string, segments: readonly SplitSegment[], op...` |
| `SpriteSheetOptions` | interface | `SpriteSheetOptions` |
| `SpriteSheetResult` | interface | `SpriteSheetResult` |
| `StillImageFormat` | type | `StillImageFormat` |
| `StillImageOptions` | interface | `StillImageOptions` |
| `StitchOptions` | interface | `StitchOptions` |
| `stitchVideos` | function | `(inputPaths: readonly string[], outputPath: string, optio...` |
| `StoryBundleBuildResult` | interface | `StoryBundleBuildResult` |
| `StoryBundleOptions` | interface | `StoryBundleOptions` |
| `StreamingEncoder` | class | `typeof StreamingEncoder` |
| `StreamingEncoderOptions` | interface | `StreamingEncoderOptions` |
| `streamingFrameBuffer` | function | `(width: number, height: number, capacity?: number): Frame...` |
| `temporaryPathFor` | function | `(targetPath: string): string` |
| `ThumbnailCandidate` | interface | `ThumbnailCandidate` |
| `ThumbnailFormat` | type | `ThumbnailFormat` |
| `ThumbnailOptions` | interface | `ThumbnailOptions` |
| `ThumbnailResult` | interface | `ThumbnailResult` |
| `ThumbnailSelection` | interface | `ThumbnailSelection` |
| `ThumbnailSize` | interface | `ThumbnailSize` |
| `TimecodeLogEntry` | interface | `TimecodeLogEntry` |
| `unregisterTempFile` | function | `(path: string): void` |
| `validateCodecContainer` | function | `(format: RenderFormat \| undefined, codec: VideoCodec): st...` |
| `VideoEncoder` | class | `typeof VideoEncoder` |
| `withAtomicOutput` | function | `(targetPath: string, writer: (tempPath: string) => Promis...` |
| `writeClipReport` | function | `(composition: Composition, outputPath: string, overwrite?...` |
| `writeFileAtomic` | function | `(targetPath: string, data: Buffer \| string, options?: Ato...` |
| `writeFrameSequence` | function | `(frames: FrameSource, outputDir: string, options?: FrameS...` |
| `writeManifestJson` | function | `(composition: Composition, outputPath: string, overwrite?...` |
| `writeSpriteSheet` | function | `(frames: FrameSource, outputPngPath: string, options?: Sp...` |
| `writeTimecodeLog` | function | `(composition: Composition, outputPath: string, overwrite?...` |
<!-- GENERATED:END -->
