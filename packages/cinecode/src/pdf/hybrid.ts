import { PDFDocument, rgb, StandardFonts, type PDFPage } from "pdf-lib";
import type { Clip, Composition, Transform, VisualClip } from "../core/types/index.js";
import { recordDegradation } from "../errors/degradations.js";
import {
  buildScopedRasterComposition,
  decomposeMatrix2d,
  resolveRenderableFrameClips,
} from "../renderer/frame-eval.js";
import { createRenderSession, type RenderSession } from "../renderer/session.js";
import { IDENTITY_MATRIX } from "../renderer/transform-matrix.js";
import {
  hexToRgb,
  isVectorPdfClip,
  renderVectorClip,
  type PdfVectorOptions,
} from "./vector.js";

export interface HybridPdfOptions {
  readonly width?: number;
  readonly height?: number;
  readonly dpi?: number;
  readonly bleedPt?: number;
  readonly cropMarks?: boolean;
  readonly title?: string;
  readonly author?: string;
  readonly frames?: readonly number[];
  readonly session?: RenderSession;
}

export interface HybridPdfBuildResult {
  readonly buffer: Buffer;
  readonly pages: number;
  readonly title: string;
  readonly vectorLayers: number;
  readonly rasterLayers: number;
}

function drawCropMarks(page: PDFPage, trimW: number, trimH: number, bleedPt: number): void {
  const markLen = Math.max(6, Math.min(18, bleedPt * 0.75 || 10));
  const c = rgb(0.15, 0.15, 0.15);
  const corners = [
    [bleedPt, bleedPt],
    [bleedPt + trimW, bleedPt],
    [bleedPt, bleedPt + trimH],
    [bleedPt + trimW, bleedPt + trimH],
  ] as const;
  for (const [cx, cy] of corners) {
    const sx = cx === bleedPt ? -1 : 1;
    const sy = cy === bleedPt ? -1 : 1;
    page.drawLine({ start: { x: cx + sx * 2, y: cy }, end: { x: cx + sx * markLen, y: cy }, thickness: 0.5, color: c });
    page.drawLine({ start: { x: cx, y: cy + sy * 2 }, end: { x: cx, y: cy + sy * markLen }, thickness: 0.5, color: c });
  }
}

/** Appends one Z-ordered hybrid vector/raster page to a PDFDocument. */
export async function appendHybridPdfPage(
  pdfDoc: PDFDocument,
  composition: Composition,
  frame: number,
  options: HybridPdfOptions = {},
): Promise<{ readonly vectorLayers: number; readonly rasterLayers: number }> {
  const trimW = options.width ?? composition.width;
  const trimH = options.height ?? composition.height;
  const bleedPt = Math.max(0, options.bleedPt ?? 0);
  const pageW = trimW + bleedPt * 2;
  const pageH = trimH + bleedPt * 2;

  const page = pdfDoc.addPage([pageW, pageH]);
  if (bleedPt > 0) {
    page.setTrimBox(bleedPt, bleedPt, trimW, trimH);
    page.setBleedBox(0, 0, pageW, pageH);
  }
  if (typeof composition.background === "string" && composition.background !== "transparent") {
    page.drawRectangle({ x: 0, y: 0, width: pageW, height: pageH, color: hexToRgb(composition.background) });
  }

  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fps = composition.fps || 30;
  const dpi = Math.max(72, Math.min(600, options.dpi ?? 300));
  const scale = Math.min(4, Math.max(1, dpi / 72));
  const vecOpts: PdfVectorOptions = { width: pageW, height: pageH, offsetX: bleedPt, offsetY: bleedPt };
  const ownSession = options.session ? null : createRenderSession({ id: "pdf-page" });
  const session = options.session ?? ownSession!;

  let vectorLayers = 0;
  let rasterLayers = 0;

  try {
    const resolved = resolveRenderableFrameClips(composition, frame, trimW, trimH, undefined, session);
    for (const item of resolved) {
      const clip = item.activeClip;
      const itemFrame = item.effectiveFrame ?? item.trackFrame ?? frame;
      const itemTime = itemFrame / fps;
      if (isVectorPdfClip(clip as Clip)) {
        const dec = item.ancestorMatrix ? decomposeMatrix2d(item.ancestorMatrix) : undefined;
        const parentTf: Transform | undefined = dec
          ? { x: dec.x, y: dec.y, scaleX: dec.scaleX, scaleY: dec.scaleY, rotation: dec.rotation }
          : undefined;
        const vecClip =
          item.trackOpacity < 1
            ? ({ ...clip, opacity: (clip.opacity ?? 1) * item.trackOpacity } as VisualClip)
            : clip;
        await renderVectorClip(page, vecClip as Clip, itemTime, fps, vecOpts, font, pdfDoc, parentTf, itemFrame);
        vectorLayers += 1;
      } else {
        const { renderFrame } = await import("../renderer/engine.js");
        const scoped = buildScopedRasterComposition(
          composition,
          clip,
          item.ancestorMatrix ?? IDENTITY_MATRIX,
          item.trackOpacity,
        );
        const rendered = await renderFrame(scoped, itemFrame, 0, { alpha: true, resolutionScale: scale, session });
        const img = await pdfDoc.embedPng(rendered.canvas.toBuffer("image/png"));
        page.drawImage(img, { x: bleedPt, y: bleedPt, width: trimW, height: trimH });
        rasterLayers += 1;
        recordDegradation({
          code: "CC2002",
          what: `pdf layer "${clip.type}"`,
          reason: `non-vector layer rasterized at ${dpi} DPI inside hybrid PDF`,
          instead: "embedded high-DPI PNG image layer",
        });
      }
    }
  } finally {
    ownSession?.dispose();
  }

  if (options.cropMarks || bleedPt > 0) drawCropMarks(page, trimW, trimH, bleedPt);
  return { vectorLayers, rasterLayers };
}

/** Builds a hybrid vector-first PDF document across one or more frames. */
export async function renderCompositionToHybridPdf(
  composition: Composition,
  options: HybridPdfOptions = {},
): Promise<HybridPdfBuildResult> {
  const pdfDoc = await PDFDocument.create();
  const title = options.title ?? composition.name;
  const frames = options.frames && options.frames.length > 0 ? options.frames : [0];
  const ownSession = options.session ? null : createRenderSession({ id: "pdf-export" });
  const sharedOpts: HybridPdfOptions = ownSession ? { ...options, session: ownSession } : options;
  let vectorLayers = 0;
  let rasterLayers = 0;
  try {
    for (const frame of frames) {
      const counts = await appendHybridPdfPage(pdfDoc, composition, frame, sharedOpts);
      vectorLayers += counts.vectorLayers;
      rasterLayers += counts.rasterLayers;
    }
  } finally {
    ownSession?.dispose();
  }
  const pages = pdfDoc.getPageCount();
  const w = options.width ?? composition.width;
  const h = options.height ?? composition.height;
  pdfDoc.setTitle(title);
  pdfDoc.setProducer("Cinecode");
  pdfDoc.setCreator("Cinecode");
  if (options.author) pdfDoc.setAuthor(options.author);
  pdfDoc.setSubject(`${pages} page${pages === 1 ? "" : "s"} at ${w}x${h}px`);
  pdfDoc.setCreationDate(new Date(0));
  pdfDoc.setModificationDate(new Date(0));
  return { buffer: Buffer.from(await pdfDoc.save()), pages, title, vectorLayers, rasterLayers };
}

/** Builds a multi-page PDF spanning multiple compositions (--pages all). */
export async function renderCompositionsToPdf(
  compositions: readonly Composition[],
  options: HybridPdfOptions = {},
): Promise<HybridPdfBuildResult> {
  const pdfDoc = await PDFDocument.create();
  const title = options.title ?? compositions[0]?.name ?? "Cinecode Document";
  const ownSession = options.session ? null : createRenderSession({ id: "pdf-export-multi" });
  const sharedOpts: HybridPdfOptions = ownSession ? { ...options, session: ownSession } : options;
  let vectorLayers = 0;
  let rasterLayers = 0;
  try {
    for (const comp of compositions) {
      const counts = await appendHybridPdfPage(pdfDoc, comp, 0, sharedOpts);
      vectorLayers += counts.vectorLayers;
      rasterLayers += counts.rasterLayers;
    }
  } finally {
    ownSession?.dispose();
  }
  const pages = pdfDoc.getPageCount();
  const w = options.width ?? compositions[0]?.width ?? 612;
  const h = options.height ?? compositions[0]?.height ?? 792;
  pdfDoc.setTitle(title);
  pdfDoc.setProducer("Cinecode");
  pdfDoc.setCreator("Cinecode");
  pdfDoc.setSubject(`${pages} page${pages === 1 ? "" : "s"} at ${w}x${h}px`);
  pdfDoc.setCreationDate(new Date(0));
  pdfDoc.setModificationDate(new Date(0));
  return { buffer: Buffer.from(await pdfDoc.save()), pages, title, vectorLayers, rasterLayers };
}
