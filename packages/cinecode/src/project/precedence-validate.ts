import { ALPHA_FORMATS, OUTPUT_PLANS, formatCapability } from "../core/output-plan.js";
import { createError, ErrorCode } from "../errors/index.js";
import type { ResolvedRenderParameters } from "./precedence-types.js";

export function validatePrecedenceConflicts(params: ResolvedRenderParameters): void {
  const caps = formatCapability(params.format.value);
  if (params.alpha.value && !caps.alpha) {
    throw createError(ErrorCode.CC1012, {
      reason: `Conflicting parameters: format '${params.format.value}' (from ${params.format.source}) does not support alpha channel (requested by ${params.alpha.source}); alpha formats are ${ALPHA_FORMATS.join(", ")}`,
    });
  }

  const formatPlan = OUTPUT_PLANS[params.format.value];
  if (params.codec.origin === "flag" && !caps.codecAllowed(params.codec.value)) {
    throw createError(ErrorCode.CC1012, {
      reason: `Conflicting parameters: codec '${params.codec.value}' (from ${params.codec.source}) is not compatible with format '${params.format.value}' (from ${params.format.source}); supported codecs for ${params.format.value} are ${formatPlan.codecs.join(", ") || "none"}`,
    });
  }

  if (params.frameWindow.value.from > params.frameWindow.value.to) {
    throw createError(ErrorCode.CC1012, {
      reason: `Conflicting parameters: start frame ${params.frameWindow.value.from} (from ${params.frameWindow.source}) cannot be greater than end frame ${params.frameWindow.value.to} (from ${params.frameWindow.source})`,
    });
  }
}
