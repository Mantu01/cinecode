import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { createError, ErrorCode } from "../../errors/codes.js";
import type { ArtifactRecord } from "./reporter-envelope.js";

export function verifyArtifact(
  artifact: ArtifactRecord,
  options?: { readonly checksum?: boolean; readonly expectedExtension?: string },
): void {
  const resolvedPath = path.resolve(artifact.path);
  if (!existsSync(resolvedPath)) {
    throw createError(ErrorCode.CC4004, {
      path: artifact.path,
      reason: `Artifact file does not exist on disk: ${artifact.path}`,
    });
  }

  const stat = statSync(resolvedPath);
  if (stat.isDirectory()) {
    if (artifact.kind === "sequence") {
      const files = readdirSync(resolvedPath);
      if (files.length === 0) {
        throw createError(ErrorCode.CC4004, {
          path: artifact.path,
          reason: `Artifact sequence directory is empty (0 frames): ${artifact.path}`,
        });
      }
      if (artifact.units !== undefined && files.length !== artifact.units) {
        throw createError(ErrorCode.CC4004, {
          path: artifact.path,
          reason: `Artifact sequence directory frame count mismatch: expected ${artifact.units} frames, found ${files.length}`,
        });
      }
    }
  } else if (stat.size === 0) {
    throw createError(ErrorCode.CC4004, {
      path: artifact.path,
      reason: `Artifact file is empty (0 bytes): ${artifact.path}`,
    });
  }

  const expectedExt = artifact.expectedExtension ?? options?.expectedExtension;
  if (expectedExt && !stat.isDirectory()) {
    const ext = path.extname(resolvedPath).toLowerCase();
    const cleanExpected = expectedExt.startsWith(".") ? expectedExt.toLowerCase() : `.${expectedExt.toLowerCase()}`;
    if (ext !== cleanExpected) {
      throw createError(ErrorCode.CC4004, {
        path: artifact.path,
        reason: `Artifact extension mismatch: expected ${cleanExpected}, got ${ext}`,
      });
    }
  }

  if (options?.checksum !== false && !stat.isDirectory()) {
    try {
      const buffer = readFileSync(resolvedPath);
      artifact.sha256 = createHash("sha256").update(buffer).digest("hex");
    } catch (err) {
      throw createError(ErrorCode.CC4004, {
        path: artifact.path,
        reason: `Failed to compute artifact checksum: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }
}
