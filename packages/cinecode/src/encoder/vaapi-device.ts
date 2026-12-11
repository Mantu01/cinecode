import { accessSync, constants, readdirSync } from "node:fs";
import { join } from "node:path";

const DEFAULT_VAAPI_DEVICE = "/dev/dri/renderD128";

/** Resolves the active Linux DRM/VAAPI render node (`/dev/dri/renderD*`). */
export function resolveVaapiDevice(override?: string): string {
  const configured = override ?? process.env.CINECODE_VAAPI_DEVICE;
  if (configured && configured.trim().length > 0) return configured.trim();
  if (process.platform !== "linux") return DEFAULT_VAAPI_DEVICE;

  try {
    const entries = readdirSync("/dev/dri")
      .filter((name) => /^renderD\d+$/.test(name))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    for (const name of entries) {
      const candidate = join("/dev/dri", name);
      try {
        accessSync(candidate, constants.R_OK);
        return candidate;
      } catch {
        // Note: continue scanning accessible render nodes
      }
    }
  } catch {
    // Note: /dev/dri absent in non-DRI containers or sandboxes
  }
  return DEFAULT_VAAPI_DEVICE;
}
