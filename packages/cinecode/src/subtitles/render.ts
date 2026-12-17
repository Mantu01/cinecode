import type { SKRSContext2D } from "@napi-rs/canvas";
import { parseColor } from "../renderer/color/parse.js";
import type { Rgba } from "../renderer/color/index.js";
import { prepareText, type TextStyle } from "../renderer/text/engine.js";
import { graphemes } from "../renderer/text/utils.js";
import { createConversion, timeInputToFrames } from "../core/time/convert.js";
import { framesToSeconds } from "../core/time/timebase.js";
import type { SubtitleClip } from "../core/types/clips.js";
import type { SubtitleCueStyle, SubtitleEntry } from "./parser.js";
import { clipSubtitles } from "./cache.js";

export interface SubtitleDisplayState {
  readonly visible: boolean;
  readonly progress: number;
  readonly displayText: string;
}

const FADE_SECONDS = 0.2;

export function computeSubtitleDisplay(entry: SubtitleEntry, currentTime: number, charReveal = false): SubtitleDisplayState {
  const visible = currentTime >= entry.startTime && currentTime < entry.endTime;
  if (!visible) {
    return { visible: false, progress: 0, displayText: "" };
  }
  const duration = Math.max(1e-6, entry.endTime - entry.startTime);
  const progress = Number.isFinite(duration)
    ? Math.min(1, Math.max(0, (currentTime - entry.startTime) / duration))
    : 1;
  let displayText = entry.text;
  if (charReveal) {
    const clusters = graphemes(entry.text);
    displayText = clusters.slice(0, Math.ceil(progress * clusters.length)).join("");
  }
  return { visible: true, progress, displayText };
}

export interface SubtitleRenderStyle {
  readonly fontSize: number;
  readonly fontFamily: string;
  readonly fillColor: string;
  readonly strokeColor: string;
  readonly strokeWidth: number;
  readonly outline: boolean;
  readonly align: "left" | "center" | "right";
  readonly position: "bottom" | "top" | "custom";
  readonly customY?: number;
  readonly crossfadeDuration: number;
}

const DEFAULT_CROSSFADE = 0.1;

export function subtitleRenderStyle(
  clip: SubtitleClip,
  cueStyle: SubtitleCueStyle | undefined,
): SubtitleRenderStyle {
  const style = clip.style ?? {};
  return {
    fontSize: style.fontSize ?? 36,
    fontFamily: style.fontFamily ?? "sans-serif",
    fillColor: style.fillColor ?? cueStyle?.color ?? "#ffffff",
    strokeColor: style.strokeColor ?? "#000000",
    strokeWidth: style.strokeWidth ?? 2,
    outline: style.outline ?? true,
    align: cueStyle?.align ?? "center",
    position: clip.position ?? "bottom",
    customY: clip.customY,
    crossfadeDuration: Math.max(0, style.crossfadeDuration ?? DEFAULT_CROSSFADE),
  };
}

export function renderSubtitle(
  ctx: SKRSContext2D,
  entry: SubtitleEntry,
  bounds: { readonly width: number; readonly height: number },
  style: SubtitleRenderStyle,
  currentTime: number,
  charReveal = false,
  yOffset = 0,
  opacityOverride?: number,
): void {
  const display = computeSubtitleDisplay(entry, currentTime, charReveal);
  if (!display.visible) return;
  const opacity = opacityOverride ?? fadeOpacity(entry, currentTime);
  if (opacity <= 0) return;

  const textStyle = buildTextStyle(entry, style, bounds.width);
  const prepared = prepareText({ style: textStyle, text: display.displayText });
  const x = alignOffset(prepared.metrics.width, style.align, bounds.width);
  const y = verticalOffset(style, bounds.height, prepared.metrics.height) + yOffset;
  prepared.draw(ctx, x, y, opacity);
}

function fadeOpacity(entry: SubtitleEntry, currentTime: number): number {
  const fadeIn = Math.min(1, (currentTime - entry.startTime) / FADE_SECONDS);
  const fadeOut = Math.min(1, (entry.endTime - currentTime) / FADE_SECONDS);
  return Math.max(0, Math.min(fadeIn, fadeOut));
}

function buildTextStyle(entry: SubtitleEntry, style: SubtitleRenderStyle, width: number): TextStyle {
  const raw = entry.rawText ?? "";
  const weight: number | string = /<b\b/i.test(raw) ? "bold" : "normal";
  const italic = /<i\b/i.test(raw) ? "italic" : "normal";
  const fill = parseColor(style.fillColor);
  const stroke: TextStyle["stroke"] = style.outline
    ? { color: rgbaWithAlpha(parseColor(style.strokeColor), 1), width: style.strokeWidth }
    : undefined;
  return {
    fontFamily: style.fontFamily,
    fontWeight: weight,
    fontStyle: italic,
    fontSize: style.fontSize,
    lineHeight: 1.2,
    letterSpacing: 0,
    align: style.align,
    maxWidth: Math.max(40, Math.round(width * 0.9)),
    fill: rgbaWithAlpha(fill, 1),
    stroke,
  };
}

function rgbaWithAlpha(rgba: Rgba, alpha: number): Rgba {
  return { ...rgba, a: alpha };
}

function alignOffset(textWidth: number, align: "left" | "center" | "right", boundsWidth: number): number {
  const margin = Math.max(8, boundsWidth * 0.05);
  if (align === "left") return margin;
  if (align === "right") return boundsWidth - margin - textWidth;
  return (boundsWidth - textWidth) / 2;
}

function verticalOffset(style: SubtitleRenderStyle, boundsHeight: number, textHeight: number): number {
  const padding = Math.max(16, boundsHeight * 0.06);
  if (style.position === "top") return padding;
  if (style.position === "custom" && style.customY !== undefined) return style.customY;
  return boundsHeight - textHeight - padding;
}

export async function renderSubtitles(
  ctx: SKRSContext2D,
  clips: readonly SubtitleClip[],
  time: number,
  width: number,
  height: number,
  fps = 30,
): Promise<void> {
  const conversion = createConversion(fps);
  for (const clip of clips) {
    const spanStart = clip.start !== undefined
      ? framesToSeconds(timeInputToFrames(clip.start, conversion), conversion)
      : 0;
    const hasExplicitEnd = clip.end !== undefined || clip.duration !== undefined;
    const spanEnd = clip.end !== undefined
      ? framesToSeconds(timeInputToFrames(clip.end, conversion), conversion)
      : clip.duration !== undefined
        ? spanStart + framesToSeconds(timeInputToFrames(clip.duration, conversion), conversion)
        : time + 1;
    if (time < spanStart || time >= spanEnd) continue;
    const currentTime = time - spanStart;
    const inlineDuration = hasExplicitEnd ? Math.max(1e-3, spanEnd - spanStart) : Number.POSITIVE_INFINITY;
    const { entries, cueStyle } = await clipSubtitles(clip, inlineDuration);
    const style = subtitleRenderStyle(clip, cueStyle);
    const stackDir = style.position === "top" ? 1 : -1;
    const pair = findCrossfadePair(entries, currentTime, style.crossfadeDuration);
    if (pair) {
      const { current, next, blend } = pair;
      let stackOffset = 0;
      if (currentTime < next.startTime) {
        renderSubtitle(ctx, current, { width, height }, style, current.endTime - 1e-6, clip.charReveal === true, stackOffset * stackDir, 1);
      } else {
        if (blend < 1) {
          renderSubtitle(ctx, current, { width, height }, style, current.endTime - 1e-6, clip.charReveal === true, stackOffset * stackDir, 1 - blend);
          stackOffset += style.fontSize * 1.4;
        }
        renderSubtitle(ctx, next, { width, height }, style, currentTime, clip.charReveal === true, stackOffset * stackDir, blend);
      }
      continue;
    }
    let stackOffset = 0;
    for (const entry of entries) {
      if (!computeSubtitleDisplay(entry, currentTime).visible) continue;
      renderSubtitle(ctx, entry, { width, height }, style, currentTime, clip.charReveal === true, stackOffset * stackDir);
      stackOffset += style.fontSize * 1.4;
    }
  }
}

interface CrossfadePair {
  readonly current: SubtitleEntry;
  readonly next: SubtitleEntry;
  readonly blend: number;
}

function findCrossfadePair(
  entries: readonly SubtitleEntry[],
  currentTime: number,
  crossfade: number,
): CrossfadePair | null {
  if (crossfade <= 0) return null;
  const current = entries.reduce<SubtitleEntry | null>(
    (best, entry) => (entry.startTime <= currentTime && (best === null || entry.startTime > best.startTime) ? entry : best),
    null,
  );
  if (!current) return null;
  const next = entries.reduce<SubtitleEntry | null>(
    (best, entry) =>
      entry !== current && entry.startTime >= current.endTime && (best === null || entry.startTime < best.startTime)
        ? entry
        : best,
    null,
  );
  if (!next) return null;
  const gap = next.startTime - current.endTime;
  if (gap < 0 || gap >= crossfade) return null;
  if (currentTime < next.startTime) return { current, next, blend: 0 };
  const blend = Math.max(0, Math.min(1, (currentTime - next.startTime) / crossfade));
  if (blend >= 1) return null;
  return { current, next, blend };
}
