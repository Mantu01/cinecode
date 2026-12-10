---
id: reference-api-encoder-1
title: cinecode/encoder (1/2)
description: API exports shard 1 for cinecode/encoder.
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

# `cinecode/encoder` (Part 1/2)

Shard 1 of 2 for `cinecode/encoder`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `AnimatedGifOptions` | interface | `AnimatedGifOptions` |
| `AnimatedGifResult` | interface | `AnimatedGifResult` |
| `AnimatedPngOptions` | interface | `AnimatedPngOptions` |
| `AnimatedPngResult` | interface | `AnimatedPngResult` |
| `AnimatedWebpOptions` | interface | `AnimatedWebpOptions` |
| `AtomicWriteError` | class | `typeof AtomicWriteError` |
| `AtomicWriteOptions` | interface | `AtomicWriteOptions` |
| `AtomicWriteResult` | interface | `AtomicWriteResult` |
| `buildHdrColorArgs` | function | `(hdr: HdrMetadata): string[]` |
| `buildInteractiveStoryBundle` | function | `(composition: Composition, options?: StoryBundleOptions):...` |
| `buildVideoEncoderArgs` | function | `(options: EncoderOptions): string[]` |
| `buildX265HdrParams` | function | `(hdr: HdrParamsInput): string` |
| `bundleStoryHtml` | function | `(composition: Composition, options?: StoryBundleOptions):...` |
| `cleanupActiveTempFiles` | function | `(): Promise<void>` |
| `cleanupStaleTempFiles` | function | `(directory: string): Promise<number>` |
| `ClipReport` | interface | `ClipReport` |
| `ClipReportEntry` | interface | `ClipReportEntry` |
| `computeFrameHash` | function | `(buffer: Buffer): string` |
| `convertMediaFormat` | function | `(inputPath: string, outputPath: string, options?: Convert...` |
| `ConvertOptions` | interface | `ConvertOptions` |
| `CreateEncoderInput` | interface | `CreateEncoderInput` |
| `createFrameStream` | function | `(encoder: StreamingEncoder): Transform` |
| `createStreamingEncoder` | function | `(options: StreamingEncoderOptions): StreamingEncoder` |
| `createVideoEncoder` | function | `(fps: number, width: number, height: number, outputPath: ...` |
| `createVideoEncoderWithEncoding` | function | `(input: CreateEncoderInput): VideoEncoder` |
| `DEFAULT_THUMBNAIL_SIZES` | const | `readonly ThumbnailSize[]` |
| `encodeAnimatedGif` | function | `(frames: FrameSource, outputPath: string, options?: Anima...` |
| `encodeAnimatedPng` | function | `(frames: FrameSource, outputPath: string, options?: Anima...` |
| `encodeAnimatedWebp` | function | `(frames: readonly Buffer[], outputPath: string, options?:...` |
| `EncoderOptions` | interface | `EncoderOptions` |
| `EncoderResult` | interface | `EncoderResult` |
| `encodeStillImage` | function | `(frame: Buffer, outputPath: string, format: StillImageFor...` |
| `exportClipReport` | function | `(composition: Composition): ClipReport` |
| `exportManifestJson` | function | `(composition: Composition): ManifestJsonExport` |
| `exportTimecodeLog` | function | `(composition: Composition, conversion?: FrameConversion):...` |
| `FfmpegResult` | interface | `FfmpegResult` |
| `FrameRingBuffer` | class | `typeof FrameRingBuffer` |
| `FrameRingBufferOptions` | interface | `FrameRingBufferOptions` |
| `FrameRingBufferStats` | interface | `FrameRingBufferStats` |
| `FrameScore` | interface | `FrameScore` |
| `FrameSequenceOptions` | interface | `FrameSequenceOptions` |
| `FrameSequenceResult` | interface | `FrameSequenceResult` |
| `FrameSource` | type | `FrameSource` |
| `generateThumbnail` | function | `(composition: Composition, outputPaths: string \| readonly...` |
| `HardwareVendor` | type | `HardwareVendor` |
| `HdrMetadata` | interface | `HdrMetadata` |
| `HwProbeEntry` | interface | `HwProbeEntry` |
| `HwProfile` | interface | `HwProfile` |
| `isSameVolume` | function | `(first: string, second: string): Promise<boolean>` |
| `listActiveTempFiles` | function | `(): readonly string[]` |
| `ManifestJsonExport` | interface | `ManifestJsonExport` |
| `pickHardwareBackend` | function | `(profile: HwProfile, codec?: ProbeVideoCodec): HardwareVe...` |
| `probeHardwareEncoders` | function | `(options?: ProbeHardwareOptions): HwProfile` |
| `promoteTempFile` | function | `(tempPath: string, targetPath: string, options?: AtomicWr...` |
| `registerTempFile` | function | `(path: string): void` |
| `RenderContentType` | type | `RenderContentType` |
| `resetHwProfileCache` | function | `(): void` |
| `resolveBitDepthPixFmt` | function | `(codec: VideoCodec \| undefined, basePixFmt: string, bitDe...` |
| `resolveContainerFormat` | function | `(format: RenderFormat \| undefined): ResolvedContainer` |
| `ResolvedContainer` | type | `ResolvedContainer` |
<!-- GENERATED:END -->
