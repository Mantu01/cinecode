import { extname, isAbsolute, resolve } from "node:path";
import type { QualitySetting, RenderFormat } from "../../core/types/index.js";
import { OUTPUT_FORMATS, outputPlanFor } from "../../core/output-plan.js";
import type { RenderCliOptions } from "./render-run.js";
import type { RenderTargetItem } from "./render-profile.js";

export interface ExpandedRenderTarget extends RenderTargetItem {
  readonly explicitOutputPath?: string;
  readonly defaultSingleFrame?: boolean;
  readonly defaultMaxPages?: number;
}

function inferFormatFromPath(pathValue: string): RenderFormat | undefined {
  const ext = extname(pathValue).toLowerCase().replace(/^\./, "");
  if (!ext) return undefined;
  if (ext === "jpeg") return "jpg";
  if (ext === "mov") return "prores";
  return (OUTPUT_FORMATS as readonly string[]).includes(ext) ? (ext as RenderFormat) : undefined;
}

/** Expands `compose({ outputs })` declarations into individual render targets unless overridden on CLI. */
export function expandRenderTargets(
  targets: readonly RenderTargetItem[],
  options: RenderCliOptions,
  root: string,
): ExpandedRenderTarget[] {
  const expanded: ExpandedRenderTarget[] = [];
  const hasCliOutputOverride = Boolean(options.out || options.format);

  for (const target of targets) {
    const outputs = target.composition.outputs;
    if (!hasCliOutputOverride && outputs && outputs.length > 0) {
      for (const desc of outputs) {
        const format = desc.format ?? inferFormatFromPath(desc.path) ?? target.format;
        const plan = format ? outputPlanFor(format) : undefined;
        const isSingleFrameFormat =
          plan?.strategy === "still" || plan?.strategy === "svg-vector" || plan?.strategy === "document";
        const resolvedPath = isAbsolute(desc.path) ? desc.path : resolve(root, desc.path);
        expanded.push({
          ...target,
          format,
          quality: (desc.quality as QualitySetting | undefined) ?? target.quality,
          crf: desc.crf,
          explicitOutputPath: resolvedPath,
          defaultSingleFrame: isSingleFrameFormat && !options.range && !options.from && !options.to && !options.maxPages,
          defaultMaxPages: format === "pdf" && !options.range && !options.to && !options.maxPages ? 1 : undefined,
        });
      }
      continue;
    }

    const effectiveFormat = options.format ?? target.format;
    const isPdfNoWindow =
      effectiveFormat === "pdf" &&
      !options.range &&
      !options.from &&
      !options.to &&
      !options.maxPages;
    expanded.push({
      ...target,
      defaultSingleFrame: isPdfNoWindow,
      defaultMaxPages: isPdfNoWindow ? 1 : undefined,
    });
  }

  return expanded;
}

