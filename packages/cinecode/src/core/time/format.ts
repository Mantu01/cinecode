import { pad2 } from "../../shared/text.js";
import { type FrameConversion } from "./convert.js";

export function formatTimecode(frameCount: number, conversion: FrameConversion): string {
  const nominalFps = Math.max(1, Math.round(conversion.fpsFloat));
  const safeFrame = Math.max(0, Math.round(frameCount));
  const framesWithinSecond = safeFrame % nominalFps;
  const totalSeconds = Math.floor(safeFrame / nominalFps);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const secondsField = totalSeconds % 60;
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(secondsField)}:${pad2(framesWithinSecond)}`;
}

export function formatSeconds(duration: number): string {
  return `${duration.toFixed(3)}s`;
}
