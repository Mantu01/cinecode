import { PDFDocument, rgb, StandardFonts, type PDFPage } from "pdf-lib";
import type { Clip, Composition, Transform, VisualClip } from "../core/types/index.js";
import { recordDegradation } from "../errors/degradations.js";
import {
  buildScopedRasterComposition,
  decomposeMatrix2d,
  resolveRenderableFrameClips,
} from "../renderer/frame-eval.js";
import { createSession, type RenderSession } from "../renderer/session.js";
import { IDENTITY_MATRIX } from "../renderer/transform-matrix.js";
import {
  hexToRgb,
  isPdfVector,
  renderVectorClip,
  type PdfVectorOptions,
} from "./pdf-vector.js";

export * from "./pdf-vector.js";

export interface PdfDocumentOptions {
  readonly width: number;
  readonly height: number;
  readonly dpi?: number;
  readonly title?: string;
}

export interface PdfBuildResult {
  readonly buffer: Buffer;
  readonly pages: number;
  readonly title: string;
}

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
  readonly rootDir?: string;
  readonly mediaDir?: string;
  readonly sourceDir?: string;
}

export interface HybridPdfBuildResult {
  readonly buffer: Buffer;
  readonly pages: number;
  readonly title: string;
  readonly vectorLayers: number;
  readonly rasterLayers: number;
}

export function applyPdfMetadata(
  doc: PDFDocument,
  options: { readonly width: number; readonly height: number; readonly title?: string; readonly author?: string },
): number {
  const pages = doc.getPageCount();
  doc.setTitle(options.title ?? "Cinecode document");
  doc.setProducer("Cinecode");
  doc.setCreator("Cinecode");
  if (options.author) doc.setAuthor(options.author);
  doc.setSubject(`${pages} page${pages === 1 ? "" : "s"} at ${options.width}x${options.height}px`);
  doc.setCreationDate(new Date(0));
  doc.setModificationDate(new Date(0));
  return pages;
}

export class PdfDocumentBuilder {
  private readonly doc: PDFDocument;
  private readonly options: Required<Pick<PdfDocumentOptions, "width" | "height" | "dpi" | "title">>;

  private constructor(doc: PDFDocument, options: Required<PdfDocumentOptions>) {
    this.doc = doc;
    this.options = options;
  }

  static async create(options: PdfDocumentOptions): Promise<PdfDocumentBuilder> {
    const doc = await PDFDocument.create();
    return new PdfDocumentBuilder(doc, {
      width: options.width,
      height: options.height,
      dpi: options.dpi ?? 150,
      title: options.title ?? "Cinecode document",
    });
  }

  get document(): PDFDocument {
    return this.doc;
  }

  get pageCount(): number {
    return this.doc.getPageCount();
  }

  get pageSize(): { readonly width: number; readonly height: number } {
    return { width: this.options.width, height: this.options.height };
  }

  async addPngFrame(png: Buffer): Promise<void> {
    const page = this.doc.addPage([this.options.width, this.options.height]);
    const isPng = png.length > 8 && png.readUInt32BE(0) === 0x89504e47;
    const img = isPng ? await page.doc.embedPng(png) : await page.doc.embedJpg(png);
    page.drawImage(img, { x: 0, y: 0, width: this.options.width, height: this.options.height });
  }

  async finish(options: { readonly author?: string } = {}): Promise<PdfBuildResult> {
    const pages = applyPdfMetadata(this.doc, {
      width: this.options.width,
      height: this.options.height,
      title: this.options.title,
      author: options.author,
    });
    const saved = await this.doc.save();
    return {
      buffer: Buffer.from(saved.buffer, saved.byteOffset, saved.byteLength),
      pages,
      title: this.options.title,
    };
  }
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

export async function appendPdfPage(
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
  const vecOpts: PdfVectorOptions = {
    width: pageW,
    height: pageH,
    offsetX: bleedPt,
    offsetY: bleedPt,
    rootDir: options.rootDir,
    mediaDir: options.mediaDir,
    sourceDir: options.sourceDir,
  };
  const ownSession = options.session ? null : createSession({ id: "pdf-page" });
  const session = options.session ?? ownSession!;
  let vectorLayers = 0;
  let rasterLayers = 0;

  try {
    const resolved = resolveRenderableFrameClips(composition, frame, trimW, trimH, undefined, session);
    for (const item of resolved) {
      const clip = item.activeClip;
      const itemFrame = item.effectiveFrame ?? item.trackFrame ?? frame;
      const itemTime = itemFrame / fps;
      if (isPdfVector(clip as Clip)) {
        const dec = item.ancestorMatrix ? decomposeMatrix2d(item.ancestorMatrix) : undefined;
        const parentTf: Transform | undefined = dec
          ? { x: dec.x, y: dec.y, scaleX: dec.scaleX, scaleY: dec.scaleY, rotation: dec.rotation }
          : undefined;
        const vecClip = item.trackOpacity < 1 ? ({ ...clip, opacity: (clip.opacity ?? 1) * item.trackOpacity } as VisualClip) : clip;
        await renderVectorClip(page, vecClip as Clip, itemTime, fps, vecOpts, font, pdfDoc, parentTf, itemFrame);
        vectorLayers += 1;
      } else {
        const { renderFrame } = await import("../renderer/engine.js");
        const scoped = buildScopedRasterComposition(composition, clip, item.ancestorMatrix ?? IDENTITY_MATRIX, item.trackOpacity);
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

async function buildHybridPdfPages(
  items: ReadonlyArray<{ readonly composition: Composition; readonly frame: number }>,
  title: string,
  sessionId: string,
  fallbackW: number,
  fallbackH: number,
  options: HybridPdfOptions,
): Promise<HybridPdfBuildResult> {
  const pdfDoc = await PDFDocument.create();
  const ownSession = options.session ? null : createSession({ id: sessionId });
  const sharedOpts: HybridPdfOptions = ownSession ? { ...options, session: ownSession } : options;
  let vectorLayers = 0;
  let rasterLayers = 0;
  try {
    for (const item of items) {
      const counts = await appendPdfPage(pdfDoc, item.composition, item.frame, sharedOpts);
      vectorLayers += counts.vectorLayers;
      rasterLayers += counts.rasterLayers;
    }
  } finally {
    ownSession?.dispose();
  }
  const pages = applyPdfMetadata(pdfDoc, { width: options.width ?? fallbackW, height: options.height ?? fallbackH, title, author: options.author });
  return { buffer: Buffer.from(await pdfDoc.save()), pages, title, vectorLayers, rasterLayers };
}

export async function hybridPdf(composition: Composition, options: HybridPdfOptions = {}): Promise<HybridPdfBuildResult> {
  const frames = options.frames && options.frames.length > 0 ? options.frames : [0];
  return buildHybridPdfPages(
    frames.map((frame) => ({ composition, frame })),
    options.title ?? composition.name,
    "pdf-export",
    composition.width,
    composition.height,
    options,
  );
}

export async function multiPdf(compositions: readonly Composition[], options: HybridPdfOptions = {}): Promise<HybridPdfBuildResult> {
  return buildHybridPdfPages(
    compositions.map((composition) => ({ composition, frame: 0 })),
    options.title ?? compositions[0]?.name ?? "Cinecode Document",
    "pdf-export-multi",
    compositions[0]?.width ?? 612,
    compositions[0]?.height ?? 792,
    options,
  );
}
