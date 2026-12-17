import { existsSync, statSync } from "node:fs";
import { basename, dirname, extname, isAbsolute, join, resolve } from "node:path";
import type { Composition } from "../../core/types/index.js";
import { allClips } from "../../core/types/tracks.js";
import { createError, ErrorCode } from "../../errors/index.js";
import { extractScene, exportObj } from "../../3d/export-obj.js";
import { buildGltf, exportGlb, exportGltf } from "../../3d/export-glb.js";
import type { PreflightContext } from "../gate/preflight.js";
import {runReport, reportResolution } from "../output/run-report.js";
import { createProjectResolver, type ProjectResolution } from "../../project/resolver.js";
import { resolveOutputPath } from "../../project/render.js";
import { writeFileAtomic } from "../../shared/atomic-fs.js";
import { registerMediaExportTargets } from "./export-media.js";

export const EXPORT_TARGET_FORMATS = [
  "glb",
  "gltf",
  "obj",
  "svg",
  "pdf",
  "wav",
  "mp3",
  "flac",
  "html",
  "json",
] as const;

export type ExportTargetFormat = (typeof EXPORT_TARGET_FORMATS)[number];

export interface ExportCliOptions {
  readonly target?: ExportTargetFormat;
  readonly file?: string;
  readonly composition?: string;
  readonly timeline?: string;
  readonly scene?: string;
  readonly out?: string;
  readonly config?: string;
  readonly root?: string;
  readonly embedAssets?: boolean;
  readonly optimize?: boolean;
  readonly pages?: string;
  readonly maxPages?: number;
  readonly dpi?: number;
  readonly overwrite?: boolean;
  readonly dryRun?: boolean;
  readonly explain?: boolean;
}

export interface ExportTargetContext {
  readonly composition: Composition;
  readonly resolution: ProjectResolution;
  readonly outputPath: string;
  readonly options: ExportCliOptions;
  readonly reportStats?: (stats: Record<string, number>) => void;
  readonly writeExtraArtifact?: (targetPath: string, data: string | Buffer, unitLabel?: string) => Promise<void>;
}

export type ExportTargetResult = string | Buffer | { readonly alreadyWritten: true; readonly bytes: number };

export type ExportTargetHandler = (ctx: ExportTargetContext) => Promise<ExportTargetResult>;

const TARGET_HANDLERS = new Map<ExportTargetFormat, ExportTargetHandler>();

export function registerExportTargetHandler(target: ExportTargetFormat, handler: ExportTargetHandler): void {
  TARGET_HANDLERS.set(target, handler);
}

function serializeCompositionJson(ctx: ExportTargetContext): string {
  const { composition, options } = ctx;
  const clips = allClips(composition.rootTimeline);
  const payload = {
    schema: "cinecode.export.v1",
    name: composition.name,
    width: composition.width,
    height: composition.height,
    fps: composition.fps,
    duration: composition.duration ?? composition.contentDuration ?? null,
    background: composition.background,
    embedAssets: options.embedAssets === true,
    optimize: options.optimize === true,
    tracks: composition.rootTimeline.tracks.map((track) => ({
      name: track.name ?? null,
      kind: track.kind ?? "visual",
      clipCount: track.clips.length,
    })),
    clips: clips.map((clip) => ({
      type: clip.type,
      name: "name" in clip ? clip.name : undefined,
      start: clip.start ?? 0,
      end: clip.end,
      duration: clip.duration,
    })),
  };
  return options.optimize ? JSON.stringify(payload) : `${JSON.stringify(payload, null, 2)}\n`;
}

registerExportTargetHandler("json", async (ctx) => serializeCompositionJson(ctx));
registerMediaExportTargets(registerExportTargetHandler);
registerExportTargetHandler("glb", async (ctx) => {
  const scene = await extractScene(ctx.composition, ctx.resolution.root, ctx.resolution.context.roots.media);
  const { stats } = buildGltf(scene);
  ctx.reportStats?.({ nodes: stats.nodes, materials: stats.materials, vertices: stats.vertices, triangles: stats.triangles });
  return exportGlb(scene);
});
registerExportTargetHandler("gltf", async (ctx) => {
  const scene = await extractScene(ctx.composition, ctx.resolution.root, ctx.resolution.context.roots.media);
  const binName = `${basename(ctx.outputPath, extname(ctx.outputPath))}.bin`;
  const result = exportGltf(scene, {
    embedAssets: ctx.options.embedAssets === true,
    optimize: ctx.options.optimize === true,
    binUri: binName,
  });
  if (result.binBuffer) {
    const binPath = join(dirname(ctx.outputPath), binName);
    if (ctx.writeExtraArtifact) {
      await ctx.writeExtraArtifact(binPath, result.binBuffer, "buffer");
    } else {
      await writeAtomicExport(binPath, result.binBuffer);
    }
  }
  ctx.reportStats?.({ nodes: result.stats.nodes, materials: result.stats.materials, vertices: result.stats.vertices, triangles: result.stats.triangles });
  return result.gltfJson;
});
registerExportTargetHandler("obj", async (ctx) => {
  const scene = await extractScene(ctx.composition, ctx.resolution.root, ctx.resolution.context.roots.media);
  const mtlName = `${basename(ctx.outputPath, extname(ctx.outputPath))}.mtl`;
  const result = exportObj(scene, { mtlFilename: mtlName });
  const mtlPath = join(dirname(ctx.outputPath), mtlName);
  if (ctx.writeExtraArtifact) {
    await ctx.writeExtraArtifact(mtlPath, result.mtl, "material");
  } else {
    await writeAtomicExport(mtlPath, result.mtl);
  }
  ctx.reportStats?.({ nodes: result.stats.objects, materials: result.stats.materials, vertices: result.stats.vertices, triangles: result.stats.triangles });
  return result.obj;
});

function inferTarget(options: ExportCliOptions): ExportTargetFormat {
  if (options.target) return options.target;
  if (options.out) {
    const ext = extname(options.out).slice(1).toLowerCase() as ExportTargetFormat;
    if ((EXPORT_TARGET_FORMATS as readonly string[]).includes(ext)) return ext;
  }
  return "json";
}

async function writeAtomicExport(targetPath: string, data: string | Buffer): Promise<number> {
  const buf = typeof data === "string" ? Buffer.from(data, "utf8") : data;
  await writeFileAtomic(targetPath, buf);
  return buf.byteLength;
}

export async function exportCommand(options: ExportCliOptions = {}, context?: PreflightContext): Promise<void> {
  if (options.target && !(EXPORT_TARGET_FORMATS as readonly string[]).includes(options.target)) {
    throw createError(ErrorCode.CC1008, {
      format: String(options.target),
      supported: EXPORT_TARGET_FORMATS.join(", "),
    });
  }
  const resolution = context?.resolution ?? await createProjectResolver({
    root: options.root,
    config: options.config,
    file: options.file,
    composition: options.composition,
    timeline: options.timeline,
    scene: options.scene,
    requireSelection: true,
  }).resolve();
  if (!context?.resolution) {
    reportResolution(resolution, false);
  }
  const composition = (await resolution.selected())[0]!;
  const target = inferTarget(options);
  if (!(EXPORT_TARGET_FORMATS as readonly string[]).includes(target)) {
    throw createError(ErrorCode.CC1008, {
      format: String(target),
      supported: EXPORT_TARGET_FORMATS.join(", "),
    });
  }

  const outputDir = resolution.context.roots.output;
  const rawOut = options.out
    ? (isAbsolute(options.out) ? options.out : resolve(resolution.root, options.out))
    : join(outputDir, "exports", `${composition.name}.${target}`);
  if (existsSync(rawOut) && statSync(rawOut).isDirectory()) {
    throw createError(ErrorCode.CC1003, {
      key: "out",
      path: rawOut,
      reason: "export output path must not be an existing directory",
    });
  }
  context?.checkWriteBoundary(rawOut);

  const outputPath = options.dryRun || options.explain
    ? rawOut
    : await resolveOutputPath(rawOut, options.overwrite === true);

  const planSummary = {
    target,
    output: outputPath,
    composition: composition.name,
    embedAssets: options.embedAssets === true,
    optimize: options.optimize === true,
    pages: options.pages,
    dpi: options.dpi,
  };

  if (options.dryRun || options.explain) {
    runReport.result({ ...planSummary, dryRun: options.dryRun === true });
    if (!runReport.isMachine()) {
      runReport.diagnostic(`Export plan: target=${target}, composition=${composition.name}, output=${outputPath}`);
    }
    return;
  }

  const handler = TARGET_HANDLERS.get(target);
  if (!handler) {
    throw createError(
      ErrorCode.CC1008,
      {
        format: target,
        supported: [...TARGET_HANDLERS.keys()].join(", "),
      },
      {
        fixHint: `Choose one of the ready export targets: ${[...TARGET_HANDLERS.keys()].join(", ")}. Run 'cinecode export --help' for the full flag list.`,
      },
    );
  }

  runReport.expectArtifact("artifact");
  let assetStats: Record<string, number> | undefined;
  const extraPaths: string[] = [];
  const payload = await handler({
    composition,
    resolution,
    outputPath,
    options,
    reportStats: (stats) => { assetStats = stats; },
    writeExtraArtifact: async (extraPath, data, unitLabel = "file") => {
      context?.checkWriteBoundary(extraPath);
      const resolvedExtra = options.overwrite === true ? extraPath : await resolveOutputPath(extraPath, false);
      await writeAtomicExport(resolvedExtra, data);
      extraPaths.push(resolvedExtra);
      runReport.artifact({ kind: "export", path: resolvedExtra, units: 1, unit: unitLabel });
    },
  });
  const bytes =
    payload !== null && typeof payload === "object" && !Buffer.isBuffer(payload) && "alreadyWritten" in payload
      ? payload.bytes
      : await writeAtomicExport(outputPath, payload);
  runReport.artifact({ kind: "export", path: outputPath, units: 1, unit: "file" });
  runReport.result({ ...planSummary, bytes, ...(extraPaths.length > 0 ? { extraOutputs: extraPaths } : {}), ...(assetStats ? { assetStats } : {}) });
  if (!runReport.isMachine()) {
    runReport.diagnostic(`Exported ${target} (${bytes} bytes) to ${outputPath}`);
  }
}
