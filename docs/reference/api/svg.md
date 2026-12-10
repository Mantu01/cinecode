---
id: reference-api-svg
title: cinecode/svg
description: API exports for cinecode/svg.
kind: reference
contract:
  type: api
  target: ./svg
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/index.md
---

# `cinecode/svg`

Import from `cinecode/svg` (35 exported symbol(s)).

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `applySvgTransform` | function | `(ctx: SKRSContext2D, transform: string \| undefined): void` |
| `buildElement` | function | `(node: ParsedNode, inherited: Readonly<Record<string, str...` |
| `CssMode` | type | `CssMode` |
| `drawSvg` | function | `(ctx: SKRSContext2D, element: SvgElement, bounds: Rect, t...` |
| `exportCompositionToSvg` | function | `(composition: Composition, frame?: number, options?: SvgS...` |
| `extractDefs` | function | `(root: ParsedNode): SvgDefs` |
| `findRootSvg` | function | `(tree: { readonly children?: readonly ParsedNode[]; }): P...` |
| `FontStrategy` | type | `FontStrategy` |
| `nodeAttr` | function | `(node: ParsedNode, name: string): string \| undefined` |
| `nodeAttrNum` | function | `(node: ParsedNode, name: string, fallback: number): number` |
| `nodeAttrs` | function | `(node: ParsedNode): Record<string, string>` |
| `ParsedNode` | interface | `ParsedNode` |
| `parseInlineStyle` | function | `(style: string \| undefined): readonly { name: string; val...` |
| `parsePathData` | function | `(d: string): SvgPathCommand[]` |
| `parseShapePaths` | function | `(tag: string, attrs: Record<string, string>): SvgPathComm...` |
| `parseSvgSource` | function | `(svgString: string, sourcePath?: string, options?: SvgPar...` |
| `parseTransformList` | function | `(transform: string \| undefined): readonly { name: string;...` |
| `pathBoundingBox` | function | `(commands: readonly SvgPathCommand[]): SvgBoundingBox` |
| `renderSvgToCanvas` | function | `(element: SvgElement, width: number, height: number): Canvas` |
| `serializeFrameToSvg` | function | `(comp: Composition, frame: number, options?: SvgSerialize...` |
| `serializeFrameToSvgAsync` | function | `(comp: Composition, frame: number, options?: SvgSerialize...` |
| `STYLE_PROPERTIES` | const | `readonly ["fill", "stroke", "stroke-width", "stroke-opaci...` |
| `SvgBoundingBox` | interface | `SvgBoundingBox` |
| `SvgDefs` | interface | `SvgDefs` |
| `SvgElement` | interface | `SvgElement` |
| `SvgExportResult` | interface | `SvgExportResult` |
| `SvgGradient` | interface | `SvgGradient` |
| `SvgGradientStop` | interface | `SvgGradientStop` |
| `SvgPathCommand` | interface | `SvgPathCommand` |
| `SvgPathKind` | type | `SvgPathKind` |
| `SvgSerializerOptions` | interface | `SvgSerializerOptions` |
| `tracePath` | function | `(ctx: SKRSContext2D, commands: readonly SvgPathCommand[])...` |
| `UnsupportedSvgClip` | interface | `UnsupportedSvgClip` |
| `unsupportedSvgClips` | function | `(comp: Composition): readonly UnsupportedSvgClip[]` |
| `writeCompositionSvgFile` | function | `(composition: Composition, outputPath: string, frame?: nu...` |
<!-- GENERATED:END -->
