import { getTextRenderer, setTextRenderer } from "@napi-rs/canvas";
import { registerBundledFonts } from "./text/bundled-fonts.js";

let initialized = false;

export function initCanvasBackend(): void {
  if (initialized) return;
  setTextRenderer("portable");
  registerBundledFonts();
  initialized = true;
}

export function getActiveTextRenderer(): "portable" | "system" {
  initCanvasBackend();
  return getTextRenderer();
}
