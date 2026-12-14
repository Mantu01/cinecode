---
id: reference-api-ir-2
title: cinecode/ir (2/2)
description: API exports shard 2 for cinecode/ir.
kind: reference
contract:
  type: api
  target: ./ir
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/ir.md
---

# `cinecode/ir` (Part 2/2)

Shard 2 of 2 for `cinecode/ir`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `AirOutputDescriptorSchema` | const | `z.ZodObject<{ path: z.ZodString; format: z.ZodOptional<z....` |
| `AirPaintSchema` | const | `z.ZodUnion<readonly [z.ZodString, z.ZodObject<{ type: z.Z...` |
| `AirParseError` | interface | `AirParseError` |
| `AirParticleClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"particle">; params: z.Z...` |
| `AirPositionSchema` | const | `z.ZodObject<{ x: z.ZodUnion<readonly [z.ZodNumber, z.ZodS...` |
| `AirShapeClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"shape">; shape: z.ZodEn...` |
| `AirSizeSchema` | const | `z.ZodUnion<readonly [z.ZodString, z.ZodTuple<[z.ZodNumber...` |
| `AirSolidClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"solid">; color: z.ZodUn...` |
| `AirSoundClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"sound">; ref: z.ZodStri...` |
| `AirStickerClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"sticker">; emoji: z.Zod...` |
| `AirSubtitleClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"subtitle">; src: z.ZodO...` |
| `AirSvgClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"svg">; src: z.ZodOption...` |
| `AirText3dClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"text3d">; text: z.ZodOp...` |
| `AirTextClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"text">; text: z.ZodStri...` |
| `AirTimeValue` | type | `string \| number` |
| `AirTimeValueSchema` | const | `z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>` |
| `AirTrack` | type | `{ id: string; clips: AirNode[]; kind?: "video" \| "audio" ...` |
| `AirTrackMatteSchema` | const | `z.ZodObject<{ trackId: z.ZodString; mode: z.ZodEnum<{ alp...` |
| `AirTrackSchema` | const | `z.ZodObject<{ id: z.ZodString; kind: z.ZodOptional<z.ZodE...` |
| `AirTransformSchema` | const | `z.ZodObject<{ x: z.ZodOptional<z.ZodNumber>; y: z.ZodOpti...` |
| `AirTransitionMarkerSchema` | const | `z.ZodObject<{ name: z.ZodString; duration: z.ZodUnion<rea...` |
| `AirTransitionNode` | type | `{ type: "transition"; name: string; duration?: string \| n...` |
| `AirTransitionNodeSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"transition">; name: z.Z...` |
| `AirTtsClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"tts">; text: z.ZodStrin...` |
| `AirUnitValueSchema` | const | `z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>` |
| `AirVideoClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"video">; src: z.ZodStri...` |
| `AirWorkAreaSchema` | const | `z.ZodObject<{ inFrame: z.ZodNumber; outFrame: z.ZodNumber...` |
| `BaseNodeProps` | const | `{ id: z.ZodOptional<z.ZodString>; parentId: z.ZodOptional...` |
| `canonicalizeAir` | function | `(air: AirDocument): string` |
| `CharacterEntry` | interface | `CharacterEntry` |
| `compileAir` | function | `(air: AirDocument, options?: AirCompileOptions): Composition` |
| `computeReadingTimeSeconds` | function | `(text: string, options?: { readonly readingWpm?: number; ...` |
| `ContentMeasurer` | interface | `ContentMeasurer` |
| `countReadableWords` | function | `(text: string, lang?: string): number` |
| `DEFAULT_DECLICK_FADE_SEC` | const | `0.01` |
| `defaultContentMeasurer` | const | `ContentMeasurer` |
| `generateAirSchemaJson` | function | `(): string` |
| `irHash` | function | `(air: AirDocument): string` |
| `lowerAir` | function | `(air: AirDocument, compileOptions?: AirCompileOptions): C...` |
| `parseAir` | function | `(input: unknown): ParseAirResult` |
| `ParseAirResult` | type | `ParseAirResult` |
| `planAudioSidechains` | function | `(air: AirDocument): SidechainConfig[]` |
| `resolveAssets` | const | `(air: AirDocument): AirDocument` |
| `resolveAudio` | const | `(air: AirDocument): AirDocument` |
| `resolveAudioPass` | function | `(air: AirDocument): AirDocument` |
| `resolveEdits` | const | `(air: AirDocument): AirDocument` |
| `resolveEditsPass` | function | `(air: AirDocument): AirDocument` |
| `resolveLayout` | const | `(air: AirDocument): AirDocument` |
| `resolveLayoutPass` | function | `(air: AirDocument, measurer?: ContentMeasurer): AirDocument` |
| `resolveTime` | const | `(air: AirDocument): AirDocument` |
| `resolveTimePass` | function | `(air: AirDocument, ctx?: TimeResolveContext): AirDocument` |
| `resolveTransitions` | const | `(air: AirDocument): AirDocument` |
<!-- GENERATED:END -->
