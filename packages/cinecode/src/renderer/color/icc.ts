import { inflateSync } from "node:zlib";
import { readFileSync } from "node:fs";
import type { ColorSpace } from "./profiles.js";

export interface IccProfileInfo {
  readonly present: boolean;
  readonly profileName?: string;
  readonly colorSpace: ColorSpace;
  readonly version?: string;
  readonly rawSize?: number;
}

function sniffProfileName(profile: Buffer): string | undefined {
  const ascii = profile.toString("latin1");
  const markers: readonly [RegExp, string][] = [
    [/Display\s*P3/i, "Display P3"],
    [/ACES|ACEScg/i, "ACES"],
    [/Rec\.?\s*2020|BT\.?\s*2020/i, "Rec. 2020"],
    [/Rec\.?\s*709|BT\.?\s*709/i, "Rec. 709"],
    [/sRGB/i, "sRGB"],
  ];
  for (const [pattern, label] of markers) {
    if (pattern.test(ascii)) return label;
  }
  return undefined;
}

function colorSpaceFromProfileName(name: string | undefined): ColorSpace {
  if (!name) return "srgb";
  const normalized = name.toLowerCase();
  if (normalized.includes("display p3") || normalized.includes("p3")) return "display-p3";
  if (normalized.includes("2020")) return "rec2020";
  if (normalized.includes("709")) return "rec709";
  if (normalized.includes("aces")) return "acescg";
  return "srgb";
}

function readPngIcc(buf: Buffer): Buffer | null {
  if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  let offset = 8;
  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString("latin1", offset + 4, offset + 8);
    const dataStart = offset + 8;
    if (type === "iCCP" && length > 0) {
      const chunk = buf.subarray(dataStart, dataStart + length);
      const nullIndex = chunk.indexOf(0);
      if (nullIndex > 0) {
        const compressed = chunk.subarray(nullIndex + 2);
        try {
          return inflateSync(compressed);
        } catch { // Note: handled: optional value absent; caller handles the fallback
          return null;
        }
      }
    }
    if (type === "IEND") break;
    offset = dataStart + length + 4;
  }
  return null;
}

function readJpegIcc(buf: Buffer): Buffer | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  const segments: Buffer[] = [];
  while (offset + 4 <= buf.length) {
    if (buf[offset] !== 0xff) break;
    const marker = buf[offset + 1]!;
    const length = buf.readUInt16BE(offset + 2);
    const dataStart = offset + 4;
    if (marker === 0xe2 && buf.toString("latin1", dataStart, dataStart + 11) === "ICC_PROFILE") {
      segments.push(buf.subarray(dataStart + 14, dataStart + length - 2));
    }
    if (marker === 0xda) break;
    offset = dataStart + length - 2;
  }
  if (segments.length === 0) return null;
  return Buffer.concat(segments);
}

export function inspectIccProfile(input: Buffer | string): IccProfileInfo {
  const buffer = typeof input === "string" ? readFileSync(input) : input;
  const profile = readPngIcc(buffer) ?? readJpegIcc(buffer);
  if (!profile || profile.length < 128) {
    return { present: false, colorSpace: "srgb" };
  }
  const name = sniffProfileName(profile);
  const versionMajor = profile[8] ?? 0;
  const versionMinor = profile[9] ?? 0;
  return {
    present: true,
    profileName: name,
    colorSpace: colorSpaceFromProfileName(name),
    version: `${versionMajor}.${versionMinor}`,
    rawSize: profile.length,
  };
}
