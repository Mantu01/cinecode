import { resolve } from "node:path";
import type { Clip, Composition, VisualClip } from "../core/types/index.js";
import {
  composition as makeComposition,
  timeline as makeTimeline,
  track as makeTrack,
} from "../core/clips/builders.js";
import { createError, ErrorCode } from "../errors/index.js";
import { loadModuleFile } from "./loader.js";
import { resolveCompositionGeometry } from "./target.js";
import { findEntry, type ManifestProject } from "./index.js";

interface ImageDef {
  readonly kind: "image";
  readonly width?: number;
  readonly height?: number;
  readonly background?: string;
  readonly build: (ctx: unknown) => Clip | readonly Clip[];
}

export interface ResolvedImage {
  readonly width: number;
  readonly height: number;
  readonly clips: readonly Clip[];
  readonly background: string;
}

export async function resolveImageClip(
  project: ManifestProject,
  imageId: string,
): Promise<ResolvedImage> {
  const entry = findEntry(project.manifest.images, imageId, "image");
  const scaleFactor = (entry as { scaleFactor?: number }).scaleFactor ?? project.config.images?.scaleFactor ?? 1;

  if (!entry.file) {
    throw createError(ErrorCode.CC3008, { path: `image:${imageId}`, expected: 'a "file" to load' });
  }
  const manifestDir = resolve(project.entryPath, "..");
  const resolved = resolve(manifestDir, entry.file);
  const raw = project.moduleCache?.get(resolved) ?? project.moduleCache?.get(entry.file) ?? (await loadModuleFile<unknown>(resolved, manifestDir, {}));
  const rawDef = typeof raw === "object" && raw !== null && (raw as ImageDef).kind === "image" ? (raw as ImageDef) : undefined;
  const width = entry.width ?? rawDef?.width ?? project.config.video?.width ?? 1920;
  const height = entry.height ?? rawDef?.height ?? project.config.video?.height ?? 1080;
  const scaledWidth = Math.round(width * scaleFactor);
  const scaledHeight = Math.round(height * scaleFactor);

  let build: Clip | readonly Clip[];
  const context = {
    width: scaledWidth,
    height: scaledHeight,
    baseWidth: width,
    baseHeight: height,
    name: entry.name,
    seed: (entry as { seed?: number }).seed ?? 0,
  };
  if (rawDef) {
    build = rawDef.build(context);
  } else if (typeof raw === "function") {
    build = (raw as (ctx: unknown) => Clip | readonly Clip[])(context);
  } else if (raw && typeof raw === "object") {
    build = raw as Clip;
  } else {
    throw createError(ErrorCode.CC3008, { path: entry.file, expected: "an image (defineImage)" }, { location: { file: entry.file } });
  }

  return {
    width: scaledWidth,
    height: scaledHeight,
    clips: Array.isArray(build) ? build : [build as Clip],
    background: (entry as { background?: string }).background ?? rawDef?.background ?? project.config.video?.background ?? "#000000",
  };
}

export async function composeImageComposition(
  project: ManifestProject,
  imageId: string,
): Promise<Composition> {
  const { config, manifest } = project;
  const entry = findEntry(manifest.images, imageId, "image");
  const resolved = await resolveImageClip(project, entry.id);
  const fps = config.video?.fps ?? 30;
  const duration = 1 / fps;
  const track = makeTrack(
    "image-track",
    resolved.clips.map((clip) => ({
      ...clip,
      start: 0,
      duration: clip.duration ?? duration,
    })) as VisualClip[],
  );
  const geometry = resolveCompositionGeometry({
    entry: {
      ...entry,
      width: entry.width ?? resolved.width,
      height: entry.height ?? resolved.height,
      background: entry.background ?? resolved.background,
    },
    config,
    contentDuration: duration,
    manifestPath: project.entryPath,
    kind: "image",
  });
  return makeComposition({
    name: entry.id,
    width: geometry.width,
    height: geometry.height,
    fps: geometry.fps,
    background: geometry.background,
    lang: config.video?.lang ?? "en",
    duration,
    contentDuration: duration,
    rootTimeline: makeTimeline([track], { name: entry.id, duration }),
  });
}
