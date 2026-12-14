---
id: reference-api-ir-1
title: cinecode/ir (1/2)
description: API exports shard 1 for cinecode/ir.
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

# `cinecode/ir` (Part 1/2)

Shard 1 of 2 for `cinecode/ir`.

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `AIR_PASS_PIPELINE` | const | `readonly AirCompilerPass[]` |
| `AirAdjustmentClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"adjustment">; width: z....` |
| `AirAnchorSchema` | const | `z.ZodEnum<{ "top-left": "top-left"; center: "center"; top...` |
| `AirAudioBusSchema` | const | `z.ZodObject<{ id: z.ZodString; parentBusId: z.ZodOptional...` |
| `AirAudioClip` | type | `{ type: "audio"; src: string; volume?: number; pan?: numb...` |
| `AirAudioClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"audio">; src: z.ZodStri...` |
| `AirAudioConfigSchema` | const | `z.ZodObject<{ sampleRate: z.ZodOptional<z.ZodNumber>; cha...` |
| `AirAudioDuckSchema` | const | `z.ZodObject<{ source: z.ZodString; by: z.ZodOptional<z.Zo...` |
| `AirAudioFadeSchema` | const | `z.ZodUnion<readonly [z.ZodUnion<readonly [z.ZodNumber, z....` |
| `AirAudioTrimSchema` | const | `z.ZodUnion<readonly [z.ZodUnion<readonly [z.ZodNumber, z....` |
| `AirAudioVisualizerClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"audioVisualizer">; trac...` |
| `AirBlendModeSchema` | const | `z.ZodEnum<{ normal: "normal"; multiply: "multiply"; scree...` |
| `AirCamera2DClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"camera2d">; x: z.ZodOpt...` |
| `AirCanvasClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"canvas">; width: z.ZodO...` |
| `AirCelClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"cel">; frames: z.ZodOpt...` |
| `AirChromaKeyClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"chromakey">; src: z.Zod...` |
| `AirCompileOptions` | interface | `AirCompileOptions` |
| `AirCompilerPass` | type | `AirCompilerPass` |
| `AirComponentClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"component">; ref: z.Zod...` |
| `AirContainerChild` | type | `AirContainerChild` |
| `AirContainerChildSchema` | const | `z.ZodType<AirContainerChild, unknown, z.core.$ZodTypeInte...` |
| `AirContainerNode` | interface | `AirContainerNode` |
| `AirContainerNodeSchema` | const | `z.ZodType<AirContainerNode, unknown, z.core.$ZodTypeInter...` |
| `AirDataVizClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"dataViz">; data: z.ZodA...` |
| `AirDocument` | type | `{ ir: "1"; name: string; fps: number; tracks: { id: strin...` |
| `AirDocumentSchema` | const | `z.ZodObject<{ $schema: z.ZodOptional<z.ZodString>; ir: z....` |
| `AirDuringSchema` | const | `z.ZodUnion<readonly [z.ZodTuple<[z.ZodString, z.ZodString...` |
| `AirEditOp` | type | `{ op: "trim"; start?: string \| number; end?: string \| num...` |
| `AirEditOpSchema` | const | `z.ZodDiscriminatedUnion<[z.ZodObject<{ op: z.ZodLiteral<"...` |
| `AirEffectRefSchema` | const | `z.ZodObject<{ name: z.ZodString; enabled: z.ZodOptional<z...` |
| `AirGradientMeshClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"gradient-mesh">; gridCo...` |
| `AirGradientStopSchema` | const | `z.ZodObject<{ color: z.ZodString; offset: z.ZodNumber; },...` |
| `AirImageClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"image">; src: z.ZodStri...` |
| `AirKeyframeMapSchema` | const | `z.ZodRecord<z.ZodString, z.ZodArray<z.ZodObject<{ at: z.Z...` |
| `AirKeyframeSpecSchema` | const | `z.ZodObject<{ at: z.ZodUnion<readonly [z.ZodNumber, z.Zod...` |
| `AirLeafNode` | type | `{ type: "text"; text: string; fontSize?: number; fontFami...` |
| `AirLeafNodeSchema` | const | `z.ZodDiscriminatedUnion<[z.ZodObject<{ type: z.ZodLiteral...` |
| `AirMarkerEntrySchema` | const | `z.ZodObject<{ id: z.ZodOptional<z.ZodString>; time: z.Zod...` |
| `AirMaskSchema` | const | `z.ZodObject<{ kind: z.ZodEnum<{ path: "path"; shape: "sha...` |
| `AirMatteSchema` | const | `z.ZodObject<{ kind: z.ZodEnum<{ alpha: "alpha"; "alpha-in...` |
| `AirMeshWarpClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"meshwarp">; src: z.ZodS...` |
| `AirModel3dClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"model3d">; src: z.ZodSt...` |
| `AirMultiCameraClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"multiCamera">; src: z.Z...` |
| `AirNode` | type | `AirNode` |
| `AirNodeSchema` | const | `z.ZodType<AirNode, unknown, z.core.$ZodTypeInternals<AirN...` |
| `AirNoiseClipSchema` | const | `z.ZodObject<{ type: z.ZodLiteral<"noise">; params: z.ZodO...` |
| `AirOutputDescriptor` | type | `{ path: string; format?: string; quality?: "draft" \| "pre...` |
<!-- GENERATED:END -->
