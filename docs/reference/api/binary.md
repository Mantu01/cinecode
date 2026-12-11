---
id: reference-api-binary
title: cinecode/binary
description: API exports for cinecode/binary.
kind: reference
contract:
  type: api
  target: ./binary
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/index.md
---

# `cinecode/binary`

Import from `cinecode/binary` (30 exported symbol(s)).

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `BinaryKind` | type | `BinaryKind` |
| `BinaryProvenance` | type | `BinaryProvenance` |
| `BinaryResolution` | interface | `BinaryResolution` |
| `BinaryResolverConfig` | interface | `BinaryResolverConfig` |
| `buildCapabilitiesFromOutputs` | function | `(versionOutput: string, encodersOutput: string, filtersOu...` |
| `computeFileSha256` | function | `(filePath: string): string` |
| `extractHardwareEncoders` | function | `(encoders: readonly string[]): string[]` |
| `FfmpegBuildInfo` | interface | `FfmpegBuildInfo` |
| `FfmpegCapabilities` | interface | `FfmpegCapabilities` |
| `getBinaryConfig` | function | `(): BinaryResolverConfig` |
| `KeyEncodersSummary` | interface | `KeyEncodersSummary` |
| `meetsMinimumFfmpegRequirements` | function | `(caps: FfmpegCapabilities, minMajor?: number, requiredEnc...` |
| `MINIMUM_FFMPEG_MAJOR_VERSION` | const | `6` |
| `parseFfmpegEncoders` | function | `(output: string): string[]` |
| `parseFfmpegFilters` | function | `(output: string): string[]` |
| `parseFfmpegVersion` | function | `(output: string): { readonly version: string; readonly ma...` |
| `platformPackageName` | function | `(platform?: string, arch?: string): string \| null` |
| `probeFfmpegCapabilities` | function | `(ffmpegPath: string, options?: { readonly cacheDir?: stri...` |
| `repairExecutable` | function | `(targetPath: string): boolean` |
| `REQUIRED_SYSTEM_ENCODERS` | const | `readonly string[]` |
| `resetBinaryCache` | function | `(): void` |
| `resetBinaryConfig` | function | `(): void` |
| `resetCapabilityCache` | function | `(): void` |
| `resolveBinary` | function | `(kind: BinaryKind, config?: BinaryResolverConfig, options...` |
| `ResolveBinaryOptions` | interface | `ResolveBinaryOptions` |
| `setBinaryConfig` | function | `(config: BinaryResolverConfig): void` |
| `summarizeKeyEncoders` | function | `(encoders: readonly string[]): KeyEncodersSummary` |
| `SUPPORTED_FFMPEG_PLATFORMS` | const | `readonly string[]` |
| `verifyBinaryIntegrity` | function | `(binaryPath: string, expectedSha256: string \| undefined, ...` |
| `versionOf` | function | `(targetPath: string, kind: BinaryKind): string` |
<!-- GENERATED:END -->
