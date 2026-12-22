import { FRAME_FORMATS, outputPlanFor, type RenderFormat } from "../core/output-plan.js";
import { UsageError } from "../errors/usage-error.js";

export type RenderCommand = "render" | "still";

export interface FormatPreflightInput {
  readonly command: RenderCommand;
  readonly format: RenderFormat;
  readonly fromFrame: number;
  readonly toFrame: number;
  readonly totalFrames?: number;
}

// Note: fails before allocating encoders/workers when strategy cannot emit requested frame window.
export function assertRenderableFormat(input: FormatPreflightInput): void {
  const plan = outputPlanFor(input.format);
  const frames = input.totalFrames !== undefined
    ? Math.max(0, input.totalFrames)
    : Math.max(0, input.toFrame - input.fromFrame);

  if (input.command === "still") {
    if (!FRAME_FORMATS.includes(input.format)) {
      throw new UsageError(
        `The still command writes one image; format '${input.format}' uses the ${plan.strategy} strategy. Use one of ${FRAME_FORMATS.join(", ")}, or \`cinecode render --format ${input.format}\`.`,
      );
    }
    if (frames > 1) {
      throw new UsageError(
        `The still command writes one frame, but the requested window is ${frames} frames (${input.fromFrame}..${input.toFrame}). Use \`cinecode render\` for an animation.`,
      );
    }
    return;
  }

  if ((plan.strategy === "still" || plan.strategy === "svg-vector") && frames > 1) {
    throw new UsageError(
      `Format '${input.format}' writes a single frame, but the requested window is ${frames} frames (${input.fromFrame}..${input.toFrame}). Use \`cinecode still --frame ${input.fromFrame}\` for one frame, or \`cinecode render --format gif\` for an animation.`,
    );
  }
}
