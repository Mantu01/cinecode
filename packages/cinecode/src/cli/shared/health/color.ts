import type { CinecodeConfig } from "../../../core/types/index.js";
import type { HealthSection } from "./types.js";

/** The colour contract the render pipeline applies to SDR outputs. */
export function collectColorHealth(config: CinecodeConfig | undefined): HealthSection {
  const colorManagement = config?.render?.colorManagement;
  const enabled = colorManagement?.enabled === true;
  const output = colorManagement?.outputColorSpace ?? "srgb";
  const transfer = enabled && output === "srgb" ? "iec61966-2-1" : "bt709";
  return {
    name: "Colour",
    status: "INFO",
    message: `SDR video: Rec.709 primaries and matrix, limited range, transfer ${transfer}${enabled ? ` (colour management output ${output})` : " (default)"}`,
    details: {
      enabled,
      workingColorSpace: colorManagement?.workingColorSpace ?? "srgb",
      outputColorSpace: output,
      matrix: "bt709",
      primaries: "bt709",
      transfer,
      range: "tv",
      jpeg: "sRGB transfer, full-range YUV",
    },
  };
}
