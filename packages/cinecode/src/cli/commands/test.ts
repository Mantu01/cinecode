import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { Canvas, loadImage } from "@napi-rs/canvas";
import { compositionTotalFrames } from "../../core/time/index.js";
import type { Composition } from "../../core/types/index.js";
import { createError, ErrorCode } from "../../errors/index.js";
import { renderStill, setMediaCacheForRenderer } from "../../renderer/engine.js";
import type { PreflightContext } from "../gate/preflight.js";
import { runReport } from "../output/run-report.js";
import { createProjectResolver, reportResolution } from "../resolve/project-resolver.js";

export interface TestCommandOptions {
  readonly file?: string;
  readonly composition?: string;
  readonly timeline?: string;
  readonly scene?: string;
  readonly root?: string;
  readonly config?: string;
  readonly frames?: number;
  readonly seed?: number;
  readonly goldenDir?: string;
  readonly updateSnapshots?: boolean;
  readonly maxDiff?: number;
  readonly maxLevelDiff?: number;
  readonly reportHtml?: string;
  readonly verbose?: boolean;
}

export interface GoldenCaseResult {
  readonly name: string;
  readonly frame: number;
  readonly status: "passed" | "failed" | "updated";
  readonly goldenPath: string;
  readonly sha256: string;
  readonly expectedSha256?: string;
  readonly sha256Match?: boolean;
  readonly diffPixels?: number;
  readonly diffRatio?: number;
  readonly ssim?: number;
  readonly psnr?: number;
  readonly reason?: string;
}

interface ImageMetrics {
  readonly diffPixels: number;
  readonly diffRatio: number;
  readonly ssim: number;
  readonly psnr: number;
  readonly diffPng: Buffer;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function sanitizeKey(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, "_");
}

function sampleFrameIndices(comp: Composition, requestedCount: number): number[] {
  const total = Math.max(1, compositionTotalFrames(comp));
  const count = Math.max(1, Math.min(total, Math.floor(requestedCount)));
  if (count === 1 || total === 1) return [0];
  if (count === 2) return [0, total - 1];
  const set = new Set<number>([0]);
  for (let i = 1; i < count - 1; i += 1) {
    set.add(Math.round((i / (count - 1)) * (total - 1)));
  }
  set.add(total - 1);
  return [...set].sort((a, b) => a - b);
}

async function decodePngRgba(buffer: Buffer): Promise<{ width: number; height: number; data: Uint8ClampedArray }> {
  const img = await loadImage(buffer);
  const canvas = new Canvas(img.width, img.height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0);
  const imgData = ctx.getImageData(0, 0, img.width, img.height);
  return { width: img.width, height: img.height, data: imgData.data };
}

async function computePixelMetrics(
  actual: { width: number; height: number; data: Uint8ClampedArray },
  expected: { width: number; height: number; data: Uint8ClampedArray },
  maxLevelDiff: number,
): Promise<ImageMetrics> {
  const w = actual.width;
  const h = actual.height;
  const n = w * h;
  const diffCanvas = new Canvas(w, h);
  const diffCtx = diffCanvas.getContext("2d");
  const diffData = diffCtx.createImageData(w, h);

  let diffPixels = 0;
  let sqSum = 0;
  let sumA = 0;
  let sumB = 0;
  let sumA2 = 0;
  let sumB2 = 0;
  let sumAB = 0;

  for (let i = 0; i < actual.data.length; i += 4) {
    const ar = actual.data[i]!;
    const ag = actual.data[i + 1]!;
    const ab = actual.data[i + 2]!;
    const aa = actual.data[i + 3]!;
    const er = expected.data[i]!;
    const eg = expected.data[i + 1]!;
    const eb = expected.data[i + 2]!;
    const ea = expected.data[i + 3]!;

    const dr = Math.abs(ar - er);
    const dg = Math.abs(ag - eg);
    const db = Math.abs(ab - eb);
    const da = Math.abs(aa - ea);
    const maxCh = Math.max(dr, dg, db, da);
    sqSum += dr * dr + dg * dg + db * db;

    const lumA = 0.2126 * ar + 0.7152 * ag + 0.0722 * ab;
    const lumB = 0.2126 * er + 0.7152 * eg + 0.0722 * eb;
    sumA += lumA;
    sumB += lumB;
    sumA2 += lumA * lumA;
    sumB2 += lumB * lumB;
    sumAB += lumA * lumB;

    if (maxCh > maxLevelDiff) {
      diffPixels += 1;
      diffData.data[i] = 255;
      diffData.data[i + 1] = 48;
      diffData.data[i + 2] = 48;
      diffData.data[i + 3] = 255;
    } else {
      diffData.data[i] = Math.round(ar * 0.35);
      diffData.data[i + 1] = Math.round(ag * 0.35);
      diffData.data[i + 2] = Math.round(ab * 0.35);
      diffData.data[i + 3] = 255;
    }
  }
  diffCtx.putImageData(diffData, 0, 0);
  const diffPng = await diffCanvas.encode("png");

  const mse = sqSum / Math.max(1, n * 3);
  const psnr = mse === 0 ? 999 : Math.round(10 * Math.log10((255 * 255) / mse) * 100) / 100;

  const muA = sumA / Math.max(1, n);
  const muB = sumB / Math.max(1, n);
  const varA = Math.max(0, sumA2 / Math.max(1, n) - muA * muA);
  const varB = Math.max(0, sumB2 / Math.max(1, n) - muB * muB);
  const cov = sumAB / Math.max(1, n) - muA * muB;
  const c1 = (0.01 * 255) ** 2;
  const c2 = (0.03 * 255) ** 2;
  const denom = (muA * muA + muB * muB + c1) * (varA + varB + c2);
  const ssim = denom > 0 ? Math.round((((2 * muA * muB + c1) * (2 * cov + c2)) / denom) * 10000) / 10000 : 1;

  return {
    diffPixels,
    diffRatio: n > 0 ? diffPixels / n : 0,
    ssim,
    psnr,
    diffPng,
  };
}

interface HtmlCaseArtifact {
  readonly label: string;
  readonly status: string;
  readonly actualB64: string;
  readonly expectedB64?: string;
  readonly diffB64?: string;
  readonly details: string;
}

function renderHtmlReport(items: readonly HtmlCaseArtifact[]): string {
  const rows = items
    .map(
      (item) => `<section style="margin:16px 0;padding:12px;border:1px solid #334155;border-radius:8px;">
  <h3>${escapeHtml(item.label)} — <strong>${escapeHtml(item.status.toUpperCase())}</strong></h3>
  <p>${escapeHtml(item.details)}</p>
  <div style="display:flex;gap:12px;flex-wrap:wrap;">
    <div><div>Actual</div><img src="data:image/png;base64,${item.actualB64}" style="max-width:320px;border:1px solid #475569"/></div>
    ${item.expectedB64 ? `<div><div>Expected</div><img src="data:image/png;base64,${item.expectedB64}" style="max-width:320px;border:1px solid #475569"/></div>` : ""}
    ${item.diffB64 ? `<div><div>Diff</div><img src="data:image/png;base64,${item.diffB64}" style="max-width:320px;border:1px solid #ef4444"/></div>` : ""}
  </div>
</section>`,
    )
    .join("\n");
  return `<!doctype html><html><head><meta charset="utf-8"><title>Cinecode Visual Test Report</title></head>
<body style="font-family:system-ui,sans-serif;background:#0f172a;color:#e2e8f0;padding:24px;">
<h1>Cinecode Test Report (${items.length} case(s))</h1>${rows}</body></html>`;
}

/** Runs deterministic golden frame & pixel/hash comparison tests across project compositions. */
export async function testCommand(
  fileOrOptions: string | TestCommandOptions = {},
  optionsOrContext?: TestCommandOptions | PreflightContext,
  maybeContext?: PreflightContext,
): Promise<void> {
  const isPositional = typeof fileOrOptions === "string";
  const trailingOpts = isPositional && typeof optionsOrContext === "object" && optionsOrContext !== null && !("writeBoundary" in optionsOrContext)
    ? (optionsOrContext as TestCommandOptions)
    : undefined;
  const options: TestCommandOptions = isPositional
    ? { ...trailingOpts, file: trailingOpts?.file ?? fileOrOptions }
    : fileOrOptions;
  const context: PreflightContext | undefined = isPositional
    ? (maybeContext ?? (optionsOrContext && "writeBoundary" in optionsOrContext ? (optionsOrContext as PreflightContext) : undefined))
    : (optionsOrContext as PreflightContext | undefined);
  const hasExplicitSelector = Boolean(options.file || options.timeline || options.scene || options.composition);
  const resolution =
    context?.resolution ??
    (await createProjectResolver({
      root: options.root,
      config: options.config,
      file: options.file,
      composition: options.composition,
      timeline: options.timeline,
      scene: options.scene,
      requireSelection: hasExplicitSelector,
    }).resolve());
  if (!context?.resolution) {
    reportResolution(resolution, options.verbose === true);
  }

  const compositions = hasExplicitSelector
    ? await resolution.selected()
    : await resolution.all();
  const targetComps = compositions.length > 0 ? compositions : await resolution.selected();
  if (targetComps.length === 0) {
    throw createError(ErrorCode.CC1010, {
      path: resolution.manifestPath,
      reason: "No compositions found to test",
    });
  }

  const media = await resolution.media();
  setMediaCacheForRenderer(media.cache);

  const goldenRoot = options.goldenDir
    ? (isAbsolute(options.goldenDir) ? options.goldenDir : resolve(resolution.root, options.goldenDir))
    : join(resolution.root, ".cinecode", "golden");
  if (options.updateSnapshots) {
    await mkdir(goldenRoot, { recursive: true });
  }

  const sampleCount = options.frames ?? 3;
  const seed = options.seed ?? 42;
  const maxDiff = options.maxDiff ?? 0;
  const maxLevelDiff = options.maxLevelDiff ?? 0;

  const cases: GoldenCaseResult[] = [];
  const htmlArtifacts: HtmlCaseArtifact[] = [];

  for (const comp of targetComps) {
    const frameIndices = sampleFrameIndices(comp, sampleCount);
    for (let i = 0; i < frameIndices.length; i += 1) {
      const frame = frameIndices[i]!;
      runReport.progress({
        phase: "testing",
        current: i + 1,
        total: frameIndices.length,
        unit: "frames",
        message: `${comp.name} @ f${frame}`,
      });
      const canvas = await renderStill(comp, frame, seed, { alpha: false });
      const actualData = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      const actualHash = createHash("sha256").update(actualData).digest("hex");
      const actualPng = await (canvas as unknown as { encode(fmt: "png"): Promise<Buffer> }).encode("png");
      const goldenPath = join(goldenRoot, `${sanitizeKey(comp.name)}--f${frame}.png`);

      if (options.updateSnapshots) {
        await writeFile(goldenPath, actualPng);
        cases.push({ name: comp.name, frame, status: "updated", goldenPath, sha256: actualHash, sha256Match: true, ssim: 1, psnr: 999, diffPixels: 0, diffRatio: 0 });
        htmlArtifacts.push({ label: `${comp.name} f${frame}`, status: "updated", actualB64: actualPng.toString("base64"), details: `sha256=${actualHash}` });
        continue;
      }

      if (!existsSync(goldenPath)) {
        const reason = `Missing golden snapshot '${goldenPath}'. Run \`cinecode test --update-snapshots\` to record.`;
        cases.push({ name: comp.name, frame, status: "failed", goldenPath, sha256: actualHash, reason });
        htmlArtifacts.push({ label: `${comp.name} f${frame}`, status: "failed", actualB64: actualPng.toString("base64"), details: reason });
        continue;
      }

      const goldenBuf = await readFile(goldenPath);
      const expected = await decodePngRgba(goldenBuf);
      const expectedHash = createHash("sha256").update(expected.data).digest("hex");
      if (canvas.width !== expected.width || canvas.height !== expected.height) {
        const reason = `Dimension mismatch: actual ${canvas.width}x${canvas.height} vs golden ${expected.width}x${expected.height}`;
        cases.push({ name: comp.name, frame, status: "failed", goldenPath, sha256: actualHash, expectedSha256: expectedHash, sha256Match: false, reason });
        htmlArtifacts.push({ label: `${comp.name} f${frame}`, status: "failed", actualB64: actualPng.toString("base64"), expectedB64: goldenBuf.toString("base64"), details: reason });
        continue;
      }

      const metrics = await computePixelMetrics(
        { width: canvas.width, height: canvas.height, data: actualData },
        expected,
        maxLevelDiff,
      );
      const passed = metrics.diffRatio <= maxDiff;
      const status = passed ? "passed" : "failed";
      const details = `ssim=${metrics.ssim}, psnr=${metrics.psnr}dB, diffPixels=${metrics.diffPixels} (${(metrics.diffRatio * 100).toFixed(3)}%)`;
      cases.push({
        name: comp.name,
        frame,
        status,
        goldenPath,
        sha256: actualHash,
        expectedSha256: expectedHash,
        sha256Match: actualHash === expectedHash,
        diffPixels: metrics.diffPixels,
        diffRatio: metrics.diffRatio,
        ssim: metrics.ssim,
        psnr: metrics.psnr,
        ...(passed ? {} : { reason: `Pixel diff ratio ${(metrics.diffRatio * 100).toFixed(3)}% exceeded max ${maxDiff * 100}%` }),
      });
      htmlArtifacts.push({
        label: `${comp.name} f${frame}`,
        status,
        actualB64: actualPng.toString("base64"),
        expectedB64: goldenBuf.toString("base64"),
        ...(passed ? {} : { diffB64: metrics.diffPng.toString("base64") }),
        details,
      });
    }
  }

  let reportPath: string | undefined;
  if (options.reportHtml) {
    reportPath = isAbsolute(options.reportHtml) ? options.reportHtml : resolve(resolution.root, options.reportHtml);
    context?.checkWriteBoundary(reportPath);
    await mkdir(dirname(reportPath), { recursive: true });
    await writeFile(reportPath, renderHtmlReport(htmlArtifacts), "utf8");
    runReport.artifact({ kind: "test-report", path: reportPath, units: cases.length, unit: "cases" });
  }

  const passed = cases.filter((c) => c.status === "passed").length;
  const updated = cases.filter((c) => c.status === "updated").length;
  const failed = cases.filter((c) => c.status === "failed").length;
  runReport.result({ total: cases.length, passed, failed, updated, skipped: 0, ...(reportPath ? { reportPath } : {}), cases });

  if (!runReport.isMachine()) {
    for (const c of cases) {
      const badge = c.status === "failed" ? "✗" : c.status === "updated" ? "↻" : "✓";
      const metric = c.ssim !== undefined ? ` (SSIM ${c.ssim}, PSNR ${c.psnr}dB)` : "";
      runReport.diagnostic(`  ${badge} ${c.name} frame ${c.frame}: ${c.status}${metric}${c.reason ? ` — ${c.reason}` : ""}`);
    }
    runReport.diagnostic(`Test summary: ${passed} passed, ${updated} updated, ${failed} failed (${cases.length} total)`);
  }

  if (failed > 0) {
    throw createError(ErrorCode.CC4002, {
      details: `${failed} of ${cases.length} golden test case(s) failed`,
    });
  }
}
