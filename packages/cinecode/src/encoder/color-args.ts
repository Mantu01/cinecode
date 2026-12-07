import type { OutputPlan } from "../core/output-plan.js";

export type SdrTransfer = "bt709" | "iec61966-2-1";

export interface SdrColorOptions {
  /** Pixel format the encoder receives after the conversion filter. */
  readonly pixFmt: string;
  /** Overrides the plan's transfer tag; defaults to the plan value. */
  readonly transfer?: SdrTransfer;
}

/** Filter and tags that convert RGB frames to tagged limited-range BT.709. */
export function buildSdrColorArgs(plan: OutputPlan, options: SdrColorOptions): string[] {
  const tags = plan.colorTags;
  if (!tags || tags.range !== "tv") return [];
  return [
    "-vf",
    `scale=out_color_matrix=${tags.matrix}:out_range=tv:flags=accurate_rnd+full_chroma_int,format=${options.pixFmt}`,
    "-colorspace",
    tags.matrix,
    "-color_primaries",
    tags.primaries,
    "-color_trc",
    options.transfer ?? tags.transfer,
    "-color_range",
    tags.range,
  ];
}

/** Transfer tag selected by the colour-management setting; BT.709 is the default. */
export function sdrTransferFor(colorManagement?: {
  readonly enabled?: boolean;
  readonly outputColorSpace?: string;
}): SdrTransfer {
  return colorManagement?.enabled === true && colorManagement.outputColorSpace === "srgb"
    ? "iec61966-2-1"
    : "bt709";
}
