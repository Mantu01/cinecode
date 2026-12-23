export type ThemePrimitive = string | number | boolean;
export type ThemeValue = ThemePrimitive | readonly ThemePrimitive[] | ThemeRecord;
export interface ThemeRecord {
  readonly [key: string]: ThemeValue | undefined;
}

export interface ThemeScaleVars {
  readonly referenceHeight?: number;
  readonly groundLevel?: number;
}

export interface ThemeCameraVars {
  readonly lens?: number;
  readonly projection?: "perspective" | "orthographic";
  readonly sensorWidth?: number;
  readonly headroom?: number;
  readonly shakeAmplitude?: number;
  readonly shakeAngle?: number;
}

export interface ThemeStrokeVars {
  readonly width?: {
    readonly hairline?: number;
    readonly thin?: number;
    readonly base?: number;
    readonly thick?: number;
  };
  readonly minPx?: number;
  readonly maxPx?: number;
  readonly cap?: "butt" | "round" | "square";
  readonly join?: "miter" | "round" | "bevel";
  readonly silhouetteFactor?: number;
  readonly creaseFactor?: number;
  readonly darken?: number;
  readonly desaturate?: number;
}

export interface ThemeShadingVars {
  readonly mode?: "flat" | "cel2" | "cel3" | "soft";
  readonly thresholds?: readonly number[];
  readonly rimWidth?: number;
  readonly shadowStrength?: number;
  readonly highlightStrength?: number;
  readonly contactShadowSize?: number;
  readonly contactShadowOpacity?: number;
}

export interface ThemeLightingVars {
  readonly azimuth?: number;
  readonly elevation?: number;
  readonly keyIntensity?: number;
  readonly ambientIntensity?: number;
  readonly preset?: "dawn" | "day" | "golden-hour" | "dusk" | "night" | "overcast";
}

export interface ThemeMaterialSpec {
  readonly diffuse?: number;
  readonly specularSize?: number;
  readonly specularStrength?: number;
  readonly rimResponse?: number;
}

export interface ThemeMotionVars {
  readonly ease?: string;
  readonly hold?: 1 | 2 | 3;
  readonly anticipation?: number;
  readonly overshoot?: number;
  readonly followThrough?: number;
  readonly stiffness?: number;
  readonly damping?: number;
  readonly mass?: number;
  readonly speedScale?: number;
  readonly cadence?: Readonly<Record<string, number>>;
}

export interface ThemeTypographyVars {
  readonly family?: string;
  readonly size?: number;
  readonly lineHeight?: number;
  readonly stroke?: number;
}

export interface ThemeLayoutVars {
  readonly safeArea?: number;
  readonly subtitlePosition?: "bottom" | "top";
  readonly subtitleMargin?: number;
  readonly bubblePadding?: number;
  readonly spacingScale?: number;
  readonly zBands?: Readonly<Record<string, number>>;
}

export interface ThemeLookVars {
  readonly bloom?: number;
  readonly grain?: number;
  readonly vignette?: number;
  readonly contrast?: number;
  readonly saturation?: number;
  readonly exposure?: number;
  readonly grade?: string;
}

export interface ThemeMixVars {
  readonly loudnessTarget?: number;
  readonly truePeakCeiling?: number;
  readonly duckDepth?: number;
  readonly busGains?: Readonly<Record<string, number>>;
  readonly defaultReverb?: number;
}

export interface ThemeRadiusVars {
  readonly sm?: number;
  readonly md?: number;
  readonly lg?: number;
}

/** Open theme variable contract; component libraries extend via interface merging. */
export interface ThemeVars {
  readonly color?: ThemeRecord;
  readonly scale?: ThemeScaleVars;
  readonly camera?: ThemeCameraVars;
  readonly stroke?: ThemeStrokeVars;
  readonly shading?: ThemeShadingVars;
  readonly lighting?: ThemeLightingVars;
  readonly material?: Readonly<Record<string, ThemeMaterialSpec>>;
  readonly motion?: ThemeMotionVars;
  readonly typography?: ThemeTypographyVars;
  readonly layout?: ThemeLayoutVars;
  readonly look?: ThemeLookVars;
  readonly mix?: ThemeMixVars;
  readonly radius?: ThemeRadiusVars;
  readonly detail?: { readonly level?: "low" | "medium" | "high" };
  readonly [key: string]: unknown;
}

export interface ThemeDefinition {
  readonly base: ThemeVars;
  readonly looks?: Readonly<Record<string, ThemeVars>>;
}

export interface ThemeResolveOptions {
  readonly componentDefaults?: ThemeVars;
  readonly look?: string;
  readonly scene?: ThemeVars;
  readonly variant?: ThemeVars;
  readonly instance?: ThemeVars;
  readonly override?: ThemeVars;
  readonly maxDepth?: number;
  readonly strict?: boolean;
}

export interface ThemeIssue {
  readonly code: string;
  readonly path: string;
  readonly message: string;
  readonly severity: "error" | "warning";
}

export interface ThemeDiffEntry {
  readonly path: string;
  readonly before: unknown;
  readonly after: unknown;
}
