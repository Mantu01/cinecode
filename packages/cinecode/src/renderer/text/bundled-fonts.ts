import { getTextRenderer, setTextRenderer } from "@napi-rs/canvas";

export interface FontRecord {
  readonly family: string;
  readonly path: string;
  readonly weight?: number;
  readonly style?: string;
  readonly scripts: readonly string[];
  readonly pack: string;
}

// Note: Cinecode ships no built-in fonts; projects register fonts explicitly via cinecode.config.ts or media/fonts.
export const BUNDLED_FONT_FAMILIES: readonly string[] = [];

export function registerBundledFonts(): readonly FontRecord[] {
  return [];
}

export function bundledFontPath(_family: string): string | undefined {
  return undefined;
}

export function bundledFonts(): readonly FontRecord[] {
  return [];
}

export function hasBundledFont(_family: string): boolean {
  return false;
}

let canvasInitialized = false;

export function initCanvasBackend(): void {
  if (canvasInitialized) return;
  setTextRenderer("portable");
  canvasInitialized = true;
}

export function textRenderer(): "portable" | "system" {
  initCanvasBackend();
  return getTextRenderer();
}
