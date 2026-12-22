import type { ThemeDefinition } from "./types.js";

function deepFreezeDefault<T>(value: T): T {
  if (typeof value !== "object" || value === null) return value;
  for (const child of Object.values(value as Record<string, unknown>)) deepFreezeDefault(child);
  return Object.freeze(value);
}

/** Neutral minimal built-in theme; keeps projects without `cinecode.theme.ts` deterministic. */
export const DEFAULT_THEME = deepFreezeDefault({
  base: {
    color: {
      background: "#000000",
      foreground: "#ffffff",
      primary: "#ffffff",
      primaryForeground: "#000000",
      secondary: "#1f1f1f",
      secondaryForeground: "#f5f5f5",
      muted: "#262626",
      mutedForeground: "#a3a3a3",
      accent: "#e5e5e5",
      accentForeground: "#171717",
      destructive: "#dc2626",
      destructiveForeground: "#ffffff",
      border: "#3f3f46",
      ring: "#a1a1aa",
    },
    scale: { referenceHeight: 1.7, groundLevel: 0 },
    camera: { lens: 35, projection: "perspective" as const, sensorWidth: 36, headroom: 0.12, shakeAmplitude: 0, shakeAngle: 0 },
    stroke: {
      width: { hairline: 0.001, thin: 0.002, base: 0.004, thick: 0.008 },
      minPx: 1,
      maxPx: 8,
      cap: "round" as const,
      join: "round" as const,
      silhouetteFactor: 1.4,
      creaseFactor: 0.7,
      darken: 0.28,
      desaturate: 0.25,
    },
    shading: { mode: "flat" as const, thresholds: [0.45], rimWidth: 0.01, shadowStrength: 0.25, highlightStrength: 0.15, contactShadowSize: 0.3, contactShadowOpacity: 0.25 },
    lighting: { azimuth: 35, elevation: 45, keyIntensity: 1, ambientIntensity: 0.35, preset: "day" as const },
    material: {},
    motion: { ease: "easeInOut", hold: 1 as const, anticipation: 0.1, overshoot: 0.05, followThrough: 0.1, stiffness: 180, damping: 20, mass: 1, speedScale: 1 },
    typography: { family: "sans-serif", size: 0.04, lineHeight: 1.25, stroke: 0 },
    layout: { safeArea: 0.05, subtitlePosition: "bottom" as const, subtitleMargin: 0.06, bubblePadding: 0.015, spacingScale: 1 },
    look: { bloom: 0, grain: 0, vignette: 0, contrast: 1, saturation: 1, exposure: 0 },
    mix: { loudnessTarget: -14, truePeakCeiling: -1, duckDepth: -9, busGains: { voice: 0, music: -6, sfx: -3, ambience: -12, foley: -6 }, defaultReverb: 0 },
    radius: { sm: 0.005, md: 0.015, lg: 0.04 },
    detail: { level: "medium" as const },
  },
  looks: {},
}) satisfies ThemeDefinition;

/** Converts world meters to pixels using camera scale. */
export function metersToPx(meters: number, pxPerMeter: number): number {
  return meters * pxPerMeter;
}

/** Converts degrees to radians. */
export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** Converts radians to degrees. */
export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

/** Converts decibels to linear amplitude gain. */
export function dbToGain(db: number): number {
  return 10 ** (db / 20);
}

/** Converts linear amplitude gain to decibels. */
export function gainToDb(gain: number): number {
  return gain <= 0 ? -Infinity : 20 * Math.log10(gain);
}
