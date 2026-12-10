import { existsSync } from "node:fs";
import { copyFile, link, symlink, writeFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { createError, ErrorCode } from "../errors/index.js";
import { isUnsafeWindowsPath } from "../media/paths.js";
import { createScopedTempDir } from "../pipeline/temp-dir.js";

export interface SafeConcatManifestOptions {
  readonly cacheDir?: string;
  readonly tempDir?: string;
  readonly jobId?: string;
}

async function stageInputSegment(sourcePath: string, linkPath: string): Promise<void> {
  try {
    await link(sourcePath, linkPath);
    return;
  } catch {
    // Note: cross-volume hardlink falls back to symlink or copy inside scoped temp dir
  }
  try {
    await symlink(sourcePath, linkPath);
    return;
  } catch {
    // Note: Windows unprivileged symlink fallback copies into scoped temp dir
  }
  await copyFile(sourcePath, linkPath);
}

/** Creates an isolated concat manifest inside `<cacheDir>/tmp/concat-*` so `media/` is never modified. */
export async function createSafeConcatManifest(
  inputPaths: readonly string[],
  options: SafeConcatManifestOptions = {},
): Promise<string> {
  if (inputPaths.length === 0) {
    throw createError(ErrorCode.CC1003, {
      key: "stitchVideos",
      path: "",
      reason: "concat manifest requires at least one input path",
    });
  }
  for (const inputPath of inputPaths) {
    if (/^[a-zA-Z]+:/.test(inputPath) && !/^[a-zA-Z]:[\\/]/.test(inputPath)) {
      throw createError(ErrorCode.CC1003, {
        key: "stitchVideos",
        path: inputPath,
        reason: "URL schemes are rejected by concat manifest",
      });
    }
    if (isUnsafeWindowsPath(inputPath)) {
      throw createError(ErrorCode.CC1003, {
        key: "stitchVideos",
        path: inputPath,
        reason: "unsafe Windows path rejected by concat manifest",
      });
    }
  }

  const scoped = await createScopedTempDir({
    cacheDir: options.cacheDir ?? options.tempDir,
    prefix: "concat",
    jobId: options.jobId,
  });

  const lines: string[] = [];
  for (let i = 0; i < inputPaths.length; i += 1) {
    const resolvedInput = resolve(inputPaths[i]!);
    const ext = extname(resolvedInput) || ".mp4";
    const segmentName = `seg-${String(i).padStart(4, "0")}${ext}`;
    const targetPath = join(scoped.path, segmentName);
    if (existsSync(resolvedInput)) {
      await stageInputSegment(resolvedInput, targetPath);
    }
    lines.push(`file '${segmentName.replace(/'/g, "'\\''")}'`);
  }

  const manifestPath = join(scoped.path, "concat-list.txt");
  await writeFile(manifestPath, `${lines.join("\n")}\n`, "utf8");
  return manifestPath;
}
