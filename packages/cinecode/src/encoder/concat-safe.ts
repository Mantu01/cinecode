import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { createError, ErrorCode } from "../errors/index.js";

function commonParentDir(paths: readonly string[]): string {
  const resolved = paths.map((p) => dirname(resolve(p)));
  const parts = resolved.map((d) => d.split(/[\\/]+/).filter(Boolean));
  const minLen = Math.min(...parts.map((p) => p.length));
  const prefix: string[] = [];
  for (let i = 0; i < minLen; i += 1) {
    const seg = parts[0]![i]!;
    if (parts.every((p) => (process.platform === "win32" ? p[i]!.toLowerCase() === seg.toLowerCase() : p[i] === seg))) {
      prefix.push(seg);
    } else {
      break;
    }
  }
  if (prefix.length === 0) {
    throw createError(ErrorCode.CC1003, {
      key: "stitchVideos",
      path: paths[0] ?? "",
      reason: "concat inputs must share a common root directory for -safe 1",
    });
  }
  return resolved[0]!.startsWith(sep) ? `${sep}${prefix.join(sep)}` : `${prefix.join(sep)}${sep}`;
}

export async function createSafeConcatManifest(inputPaths: readonly string[]): Promise<string> {
  const baseDir = commonParentDir(inputPaths);
  const relPaths = inputPaths.map((p) => relative(baseDir, resolve(p)).replace(/\\/g, "/"));
  const listArg = relPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join("\n") + "\n";
  const manifestPath = join(baseDir, `.cinecode-concat-${randomUUID()}.txt`);
  await writeFile(manifestPath, listArg, "utf-8");
  return manifestPath;
}
