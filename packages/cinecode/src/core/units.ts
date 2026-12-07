import { createError, ErrorCode } from "../errors/index.js";

export const UNIT_GRAMMAR = "number (px), 50%, 10vw, 10vh, 1.5em, or safe (safe-area inset)";

export interface UnitContext {
  readonly containerWidth: number;
  readonly containerHeight: number;
  readonly viewportWidth?: number;
  readonly viewportHeight?: number;
  readonly axis?: "x" | "y" | "font";
  readonly fontSize?: number;
  readonly safeInset?: number;
}

export type UnitValue = number | string;

export const SIZE_PRESETS: Readonly<Record<string, { readonly width: number; readonly height: number }>> = {
  "720p": { width: 1280, height: 720 },
  "1080p": { width: 1920, height: 1080 },
  "1440p": { width: 2560, height: 1440 },
  "4k": { width: 3840, height: 2160 },
  "8k": { width: 7680, height: 4320 },
  "16:9": { width: 1920, height: 1080 },
  "9:16": { width: 1080, height: 1920 },
  "4:5": { width: 1080, height: 1350 },
  "1:1": { width: 1080, height: 1080 },
  "4:3": { width: 1440, height: 1080 },
  "21:9": { width: 2520, height: 1080 },
};

export type SizeInput =
  | keyof typeof SIZE_PRESETS
  | string
  | readonly [number, number]
  | { readonly width: number; readonly height: number };

export function parseUnit(input: UnitValue, context: UnitContext): number {
  if (typeof input === "number") {
    if (!Number.isFinite(input)) {
      throw createError(ErrorCode.CC1012, { reason: `Invalid unit ${input}: not finite. Accepted forms: ${UNIT_GRAMMAR}.` });
    }
    return input;
  }
  const text = input.trim().toLowerCase();
  if (text.length === 0) {
    throw createError(ErrorCode.CC1012, { reason: `Invalid unit "${input}": empty value. Accepted forms: ${UNIT_GRAMMAR}.` });
  }
  if (text === "safe") {
    return context.safeInset ?? Math.round(Math.min(context.containerWidth, context.containerHeight) * 0.05);
  }
  const pxMatch = /^(-?\d+(?:\.\d+)?)px$/.exec(text);
  if (pxMatch) return Number(pxMatch[1]);

  const pctMatch = /^(-?\d+(?:\.\d+)?)%$/.exec(text);
  if (pctMatch) {
    const pct = Number(pctMatch[1]) / 100;
    const base = context.axis === "y"
      ? context.containerHeight
      : context.axis === "font"
        ? (context.fontSize ?? 16)
        : context.containerWidth;
    return pct * base;
  }

  const vwMatch = /^(-?\d+(?:\.\d+)?)vw$/.exec(text);
  if (vwMatch) {
    return (Number(vwMatch[1]) / 100) * (context.viewportWidth ?? context.containerWidth);
  }

  const vhMatch = /^(-?\d+(?:\.\d+)?)vh$/.exec(text);
  if (vhMatch) {
    return (Number(vhMatch[1]) / 100) * (context.viewportHeight ?? context.containerHeight);
  }

  const emMatch = /^(-?\d+(?:\.\d+)?)em$/.exec(text);
  if (emMatch) {
    return Number(emMatch[1]) * (context.fontSize ?? 16);
  }

  if (/^-?\d+(?:\.\d+)?$/.test(text)) {
    return Number(text);
  }

  throw createError(ErrorCode.CC1012, {
    reason: `Invalid unit "${input}". Accepted forms: ${UNIT_GRAMMAR}.`,
  });
}

export function resolveSizePreset(
  input: SizeInput,
  options: { readonly requireEven?: boolean } = {},
): { readonly width: number; readonly height: number } {
  let width: number;
  let height: number;
  if (typeof input === "string") {
    const dimMatch = /^(\d+)x(\d+)$/i.exec(input.trim());
    if (dimMatch) {
      width = Number(dimMatch[1]);
      height = Number(dimMatch[2]);
    } else {
      const preset = SIZE_PRESETS[input.toLowerCase()];
      if (!preset) {
        throw createError(ErrorCode.CC1012, {
          reason: `Unknown size preset "${input}". Supported: ${Object.keys(SIZE_PRESETS).join(", ")}.`,
        });
      }
      width = preset.width;
      height = preset.height;
    }
  } else if (Array.isArray(input)) {
    width = input[0];
    height = input[1];
  } else {
    const obj = input as { readonly width: number; readonly height: number };
    width = obj.width;
    height = obj.height;
  }

  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw createError(ErrorCode.CC1012, {
      reason: `Size dimensions must be positive integers, got ${width}x${height}.`,
    });
  }

  if (options.requireEven !== false && (width % 2 !== 0 || height % 2 !== 0)) {
    const suggestedW = width % 2 === 0 ? width : width + 1;
    const suggestedH = height % 2 === 0 ? height : height + 1;
    throw createError(
      ErrorCode.CC1012,
      { reason: `Odd frame dimensions ${width}x${height} are incompatible with 4:2:0 video formats.` },
      { fixHint: `Use even dimensions such as ${suggestedW}x${suggestedH}.` },
    );
  }

  return { width, height };
}
