import { existsSync } from "node:fs";
import type { Clip, SubtitleClip } from "../types/clips.js";
import { clipName } from "../types/clips.js";
import { resolveSubtitleFilePath } from "../../subtitles/cache.js";
import { AUTHORING_CODES, authoringIssue, type ValidationIssue } from "./errors.js";

/** Validates a subtitle track clip or subtitle node on a visual track. */
export function validateSubtitleClipIssue(
  clip: Clip,
  trackName?: string,
  position?: { file: string; line: number; column: number },
): ValidationIssue | null {
  const subClip = clip as SubtitleClip;
  const filePath = resolveSubtitleFilePath(subClip);
  if (filePath !== undefined) {
    if (!existsSync(filePath)) {
      return authoringIssue(AUTHORING_CODES.invalidComposition, `Subtitle file not found: "${filePath}"`, {
        clipName: clipName(clip),
        trackName,
        position,
      });
    }
    return null;
  }
  const inlineText = subClip.text ?? subClip.src;
  if (typeof inlineText !== "string" || inlineText.trim().length === 0) {
    return authoringIssue(
      AUTHORING_CODES.invalidComposition,
      "Subtitle clip requires either a subtitle file path or non-empty text",
      {
        clipName: clipName(clip),
        trackName,
        position,
      },
    );
  }
  return null;
}

