---
id: reference-api-pdf
title: cinecode/pdf
description: API exports for cinecode/pdf.
kind: reference
contract:
  type: api
  target: ./pdf
stability: stable
since: "1.0.0"
deprecated: false
replaced_by: null
token_budget: 1500
related:
  - reference/api/index.md
---

# `cinecode/pdf`

Import from `cinecode/pdf` (26 exported symbol(s)).

<!-- GENERATED:START id="exports" -->
| Symbol | Kind | Signature |
| --- | --- | --- |
| `appendHybridPdfPage` | function | `(pdfDoc: PDFDocument, composition: Composition, frame: nu...` |
| `appendVectorPage` | function | `(pdfDoc: PDFDocument, composition: Composition, frame: nu...` |
| `compositionToVectorPdf` | function | `(composition: Composition, frame: number, options: PdfVec...` |
| `drawCircle` | function | `(page: PDFPage, circle: { readonly cx: number; readonly c...` |
| `drawPath` | function | `(page: PDFPage, segments: readonly PathSegment[], style: ...` |
| `drawRect` | function | `(page: PDFPage, rect: { readonly x: number; readonly y: n...` |
| `drawSvgPathString` | function | `(page: PDFPage, d: string, style: ShapeStyle, pageHeight?...` |
| `generatePdf` | function | `(pages: PdfPageContent[][], options?: PdfOptions): Promis...` |
| `hexToRgb` | function | `(hex: string): ReturnType<typeof rgb>` |
| `hexToRgba` | function | `(hex: string): { readonly color: ReturnType<typeof rgb>; ...` |
| `HybridPdfBuildResult` | interface | `HybridPdfBuildResult` |
| `HybridPdfOptions` | interface | `HybridPdfOptions` |
| `isClipActive` | function | `(clip: { readonly start?: number \| string; readonly durat...` |
| `isVectorOnly` | function | `(composition: Composition): boolean` |
| `isVectorPdfClip` | function | `(clip: Clip): boolean` |
| `PdfBuildResult` | interface | `PdfBuildResult` |
| `PdfDocumentBuilder` | class | `typeof PdfDocumentBuilder` |
| `PdfDocumentOptions` | interface | `PdfDocumentOptions` |
| `PdfOptions` | interface | `PdfOptions` |
| `PdfPageContent` | interface | `PdfPageContent` |
| `PdfShapeContent` | interface | `PdfShapeContent` |
| `PdfVectorOptions` | interface | `PdfVectorOptions` |
| `renderCompositionsToPdf` | function | `(compositions: readonly Composition[], options?: HybridPd...` |
| `renderCompositionToHybridPdf` | function | `(composition: Composition, options?: HybridPdfOptions): P...` |
| `renderVectorClip` | function | `(page: PDFPage, clip: Clip, time: number, fps: number, op...` |
| `resolvePdfColorHex` | function | `(color: ColorValue \| undefined): string \| undefined` |
| `selectStandardFontName` | function | `(family?: string, weight?: number \| string): StandardFonts` |
| `ShapeStyle` | interface | `ShapeStyle` |
<!-- GENERATED:END -->
