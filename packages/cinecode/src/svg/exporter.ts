import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Composition } from "../core/types/index.js";
import {
  serializeFrameToSvgAsync,
  type SvgSerializerOptions,
} from "./serializer.js";

export interface SvgExportResult {
  readonly svg: string;
  readonly bytes: number;
  readonly hybridClips: readonly string[];
}

export async function exportCompositionToSvg(
  composition: Composition,
  frame = 0,
  options: SvgSerializerOptions = {},
): Promise<SvgExportResult> {
  const { svg, hybridClips } = await serializeFrameToSvgAsync(composition, frame, options);
  return { svg, bytes: Buffer.byteLength(svg, "utf8"), hybridClips };
}

export async function writeCompositionSvgFile(
  composition: Composition,
  outputPath: string,
  frame = 0,
  options: SvgSerializerOptions = {},
): Promise<SvgExportResult> {
  const result = await exportCompositionToSvg(composition, frame, options);
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, result.svg, "utf8");
  return result;
}
