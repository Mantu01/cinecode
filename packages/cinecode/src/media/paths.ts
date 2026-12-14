import { existsSync, realpathSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import type { CinecodeConfig } from "../core/types/index.js";
import { createError, ErrorCode } from "../errors/codes.js";
import { emitDiagnosticNote } from "../observability/notes.js";
import { CASE_INSENSITIVE_PATHS, isPathInside } from "../shared/path-guard.js";

export { isPathInside };

const WIN_DEVICE_RE = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\..*)?$/i;

/** Returns true if `filePath` uses unsafe Windows forms (NUL bytes, UNC, device namespace, reserved names, or trailing dots/spaces). */
export function isUnsafeWindowsPath(filePath: string): boolean {
  if (filePath.includes("\0")) return true;
  if (/^\\\\[.?]\\/.test(filePath) || /^\\\\[^\\]/.test(filePath) || /^\/\/[^/]/.test(filePath)) {
    return true;
  }
  const segments = filePath.split(/[\\/]+/).filter(Boolean);
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i]!;
    if (i === 0 && /^[a-zA-Z]:$/.test(seg)) continue;
    if (WIN_DEVICE_RE.test(seg)) return true;
    if (seg !== "." && seg !== ".." && /[. ]$/.test(seg)) return true;
  }
  return false;
}

/** Resolves `filePath` to its realpath, or resolves against the nearest existing ancestor when the leaf does not exist yet. */
export function resolveRealPathOrAncestor(filePath: string): string {
  const abs = resolve(filePath);
  if (existsSync(abs)) {
    try {
      return realpathSync(abs);
    // Note: handled: fallback to lexical path when realpath fails
    } catch {
      return abs;
    }
  }
  let cur = dirname(abs);
  const tail: string[] = [abs.slice(cur.length).replace(/^[\\/]+/, "")];
  while (!existsSync(cur) && cur !== dirname(cur)) {
    const next = dirname(cur);
    tail.unshift(cur.slice(next.length).replace(/^[\\/]+/, ""));
    cur = next;
  }
  let realBase = cur;
  if (existsSync(cur)) {
    try {
      realBase = realpathSync(cur);
    // Note: handled: fallback to lexical base path when realpath fails
    } catch {
      realBase = cur;
    }
  }
  return resolve(realBase, ...tail);
}

/** Validates that `targetPath` is inside `rootDir` after symlink resolution and Windows path safety checks. */
export function assertPathInsideRoot(rootDir: string, targetPath: string, key = "path"): string {
  if (isUnsafeWindowsPath(targetPath)) {
    throw createError(ErrorCode.CC1003, {
      key,
      path: targetPath,
      reason: `unsafe path "${targetPath}" is not permitted`,
    });
  }
  const realRoot = resolveRealPathOrAncestor(rootDir);
  const realTarget = resolveRealPathOrAncestor(targetPath);
  if (!isPathInside(realRoot, realTarget)) {
    throw createError(ErrorCode.CC1003, {
      key,
      path: targetPath,
      reason: `path "${targetPath}" resolves to "${realTarget}" which escapes root "${realRoot}"`,
    });
  }
  return realTarget;
}

/** Converts backslashes to forward slashes for POSIX-compliant relative paths. */
export function toPosixPath(filePath: string): string {
  return filePath.replace(/\\/g, "/");
}

/** Computes a relative path formatted with POSIX forward slashes. */
export function toPosixRelative(from: string, to: string): string {
  return relative(from, to).replace(/\\/g, "/");
}

/** Canonical path identity for caching and indexing (resolved, lowercase on Windows/macOS, with optional mtime/size). */
export function canonicalPathIdentity(
  filePath: string,
  statInfo?: { readonly mtimeMs?: number; readonly size?: number },
): string {
  let resolved = resolve(filePath);
  try {
    resolved = realpathSync(filePath);
  // Note: handled: best-effort operation; failure is non-fatal
  } catch {
    // Note: fallback to lexical path if file does not exist yet
  }
  if (CASE_INSENSITIVE_PATHS) {
    resolved = resolved.toLowerCase();
  }
  const posix = resolved.replace(/\\/g, "/");
  if (statInfo && statInfo.mtimeMs !== undefined && statInfo.size !== undefined) {
    return `${posix}:${statInfo.mtimeMs}:${statInfo.size}`;
  }
  return posix;
}

export interface MediaResolutionOptions {
  readonly reportNote?: boolean;
}

/**
 * Single authoritative media file resolver.
 *
 * Resolves references against `mediaDir` (or `sourceDir` when `allowCoLocatedMedia` is true).
 * Canonicalizes using realpath, enforces root boundaries, rejects symlink escapes,
 * and eliminates silent project root fallback.
 */
export function resolveMediaFilePath(
  ref: string,
  rootDir: string,
  config: Partial<CinecodeConfig> | { mediaDir?: string; sourceDir?: string; allowCoLocatedMedia?: boolean },
  options: MediaResolutionOptions = {},
): string {
  const projectRoot = resolve(rootDir);
  const mediaDir = resolve(projectRoot, config.mediaDir ?? "media");
  const sourceDir = resolve(projectRoot, config.sourceDir ?? "src");
  const allowCoLocated = config.allowCoLocatedMedia === true;

  if (isUnsafeWindowsPath(ref)) {
    throw createError(
      ErrorCode.CC1003,
      {
        key: "media",
        path: ref,
        reason: `media reference "${ref}" uses an unsafe path form`,
      },
      {
        fixHint: `Use a relative path without Windows device names, UNC prefixes, or trailing dots/spaces inside "${mediaDir}"`,
      },
    );
  }

  // Re-encode or traversal checks on ref
  const lexicalMedia = resolve(mediaDir, ref);
  const escapesMedia = !isPathInside(mediaDir, lexicalMedia);

  if (escapesMedia) {
    if (!allowCoLocated) {
      throw createError(
        ErrorCode.CC1003,
        {
          key: "media",
          path: ref,
          reason: `media reference "${ref}" resolves to "${lexicalMedia}" which escapes allowed media root "${mediaDir}"`,
        },
        {
          location: { file: lexicalMedia },
          fixHint: `Keep media files inside "${mediaDir}" or set allowCoLocatedMedia: true in config`,
        },
      );
    }
    // Co-location enabled: verify it doesn't escape project root
    if (!isPathInside(projectRoot, lexicalMedia)) {
      throw createError(
        ErrorCode.CC1003,
        {
          key: "media",
          path: ref,
          reason: `media reference "${ref}" resolves to "${lexicalMedia}" which escapes project root "${projectRoot}"`,
        },
        {
          location: { file: lexicalMedia },
          fixHint: `Keep media references inside project root "${projectRoot}"`,
        },
      );
    }
  }

  // 1. Check in mediaDir
  if (existsSync(lexicalMedia)) {
    let canonicalMedia = lexicalMedia;
    try {
      canonicalMedia = realpathSync(lexicalMedia);
    // Note: handled: best-effort operation; failure is non-fatal
    } catch {
      // Note: fallback to lexical path if file does not exist
    }

    const canonicalMediaRoot = existsSync(mediaDir) ? realpathSync(mediaDir) : mediaDir;
    if (!isPathInside(canonicalMediaRoot, canonicalMedia)) {
      if (!allowCoLocated) {
        throw createError(
          ErrorCode.CC1003,
          {
            key: "media",
            path: ref,
            reason: `media reference "${ref}" resolves via symlink to "${canonicalMedia}" which escapes allowed media root "${mediaDir}"`,
          },
          {
            location: { file: canonicalMedia },
            fixHint: `Ensure symlink target stays inside media root "${mediaDir}"`,
          },
        );
      }
      const canonicalProjectRoot = existsSync(projectRoot) ? realpathSync(projectRoot) : projectRoot;
      if (!isPathInside(canonicalProjectRoot, canonicalMedia)) {
        throw createError(
          ErrorCode.CC1003,
          {
            key: "media",
            path: ref,
            reason: `media reference "${ref}" resolves via symlink to "${canonicalMedia}" which escapes project root "${projectRoot}"`,
          },
          {
            location: { file: canonicalMedia },
            fixHint: `Ensure symlink target stays inside project root "${projectRoot}"`,
          },
        );
      }
      if (options.reportNote !== false) {
        emitDiagnosticNote(`Resolved co-located media "${ref}" from ${canonicalMedia}`);
      }
      return canonicalMedia;
    }
    return canonicalMedia;
  }

  // 2. Check in sourceDir if co-located media allowed
  if (allowCoLocated) {
    const lexicalSource = resolve(sourceDir, ref);
    if (!isPathInside(projectRoot, lexicalSource)) {
      throw createError(
        ErrorCode.CC1003,
        {
          key: "media",
          path: ref,
          reason: `media reference "${ref}" resolves to "${lexicalSource}" which escapes project root "${projectRoot}"`,
        },
        {
          location: { file: lexicalSource },
          fixHint: `Keep media references inside project root "${projectRoot}"`,
        },
      );
    }
    if (existsSync(lexicalSource)) {
      let canonicalSource = lexicalSource;
      try {
        canonicalSource = realpathSync(lexicalSource);
      // Note: handled: best-effort operation; failure is non-fatal
      } catch {
        // Note: fallback to lexical path if file does not exist
      }
      const canonicalProjectRoot = existsSync(projectRoot) ? realpathSync(projectRoot) : projectRoot;
      if (!isPathInside(canonicalProjectRoot, canonicalSource)) {
        throw createError(
          ErrorCode.CC1003,
          {
            key: "media",
            path: ref,
            reason: `media reference "${ref}" resolves via symlink to "${canonicalSource}" which escapes project root "${projectRoot}"`,
          },
          {
            location: { file: canonicalSource },
            fixHint: `Ensure symlink target stays inside project root "${projectRoot}"`,
          },
        );
      }
      if (options.reportNote !== false) {
        emitDiagnosticNote(`Resolved co-located media "${ref}" from ${canonicalSource}`);
      }
      return canonicalSource;
    }
  }

  // 3. Not found anywhere (no project-root fallback)
  const searched = [lexicalMedia];
  if (allowCoLocated) {
    searched.push(resolve(sourceDir, ref));
  } else {
    searched.push(`${resolve(sourceDir, ref)} (co-located search disabled; enable allowCoLocatedMedia in config)`);
  }

  throw createError(
    ErrorCode.CC2001,
    { path: `${ref}. Searched locations:\n  - ${searched.join("\n  - ")}` },
    {
      location: { file: lexicalMedia },
      fixHint: `Verify media exists in media root at ${mediaDir} or enable allowCoLocatedMedia in config`,
    },
  );
}

/** Resolves a readable project asset strictly inside `mediaDir` or `sourceDir`, enforcing Four-Roots isolation. */
export function resolveProjectReadPath(
  ref: string,
  rootDir: string,
  options: { readonly mediaDir?: string; readonly sourceDir?: string; readonly reportNote?: boolean } = {},
): string {
  const projectRoot = resolve(rootDir);
  const mediaDir = resolve(projectRoot, options.mediaDir ?? "media");
  const sourceDir = resolve(projectRoot, options.sourceDir ?? "src");
  const lexicalMedia = resolve(mediaDir, ref);
  const lexicalSource = resolve(sourceDir, ref);
  if (!isPathInside(mediaDir, lexicalMedia) && !isPathInside(sourceDir, lexicalSource)) {
    throw createError(
      ErrorCode.CC1003,
      {
        key: "media",
        path: ref,
        reason: `asset reference "${ref}" escapes Four-Roots read boundaries (${mediaDir} / ${sourceDir})`,
      },
      {
        location: { file: lexicalMedia },
        fixHint: `Keep asset references inside mediaDir "${mediaDir}" or sourceDir "${sourceDir}"`,
      },
    );
  }
  const resolved = resolveMediaFilePath(
    ref,
    projectRoot,
    { mediaDir, sourceDir, allowCoLocatedMedia: true },
    { reportNote: options.reportNote ?? false },
  );
  const canonicalMedia = existsSync(mediaDir) ? realpathSync(mediaDir) : mediaDir;
  const canonicalSource = existsSync(sourceDir) ? realpathSync(sourceDir) : sourceDir;
  if (!isPathInside(canonicalMedia, resolved) && !isPathInside(canonicalSource, resolved)) {
    throw createError(
      ErrorCode.CC1003,
      {
        key: "media",
        path: ref,
        reason: `asset reference "${ref}" resolves via symlink outside Four-Roots read boundaries (${mediaDir} / ${sourceDir})`,
      },
      {
        location: { file: resolved },
        fixHint: `Keep symlink targets inside mediaDir "${mediaDir}" or sourceDir "${sourceDir}"`,
      },
    );
  }
  return resolved;
}

/** Resolves an explicit output path against the project root. */
export function resolveOutputPath(projectRoot: string, outputPath: string): string {
  return resolve(projectRoot, outputPath);
}
