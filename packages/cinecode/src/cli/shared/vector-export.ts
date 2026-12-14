import { writeFile } from "node:fs/promises";
import type { Composition } from "../../core/types/index.js";
import { withAtomicOutput } from "../../encoder/output.js";
import { renderCompositionToHybridPdf } from "../../pdf/index.js";
import type { RenderSession } from "../../renderer/session.js";
import { exportCompositionToSvg, type SvgExportResult } from "../../svg/exporter.js";

export async function renderSingleFrameSvg(
  composition: Composition,
  frame: number,
  options: {
    readonly optimize?: boolean;
    readonly rootDir?: string;
    readonly mediaDir?: string;
    readonly sourceDir?: string;
    readonly session?: RenderSession;
  } = {},
): Promise<SvgExportResult> {
  return exportCompositionToSvg(composition, frame, {
    optimize: options.optimize ?? true,
    rootDir: options.rootDir,
    mediaDir: options.mediaDir,
    sourceDir: options.sourceDir,
    session: options.session,
  });
}

export async function renderHybridPdfFrames(
  composition: Composition,
  options: {
    readonly frames: readonly number[];
    readonly dpi?: number;
    readonly title?: string;
    readonly session?: RenderSession;
  },
): Promise<Awaited<ReturnType<typeof renderCompositionToHybridPdf>>> {
  return renderCompositionToHybridPdf(composition, {
    frames: options.frames,
    dpi: options.dpi,
    title: options.title ?? composition.name,
    session: options.session,
  });
}

export async function writeSingleFrameVectorFile(
  composition: Composition,
  frame: number,
  format: "svg" | "pdf",
  outputPath: string,
  options: { readonly rootDir?: string; readonly mediaDir?: string; readonly sourceDir?: string } = {},
): Promise<{ readonly pages: number }> {
  if (format === "svg") {
    const svgOut = await renderSingleFrameSvg(composition, frame, { optimize: true, ...options });
    await withAtomicOutput(outputPath, async (staged) => {
      await writeFile(staged, svgOut.svg, "utf8");
    });
    return { pages: 1 };
  }
  const pdfOut = await renderHybridPdfFrames(composition, { frames: [frame] });
  await withAtomicOutput(outputPath, async (staged) => {
    await writeFile(staged, pdfOut.buffer);
  });
  return { pages: pdfOut.pages };
}
