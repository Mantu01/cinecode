import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import type { Clip, Composition, FontEntry, VisualClip } from "../core/types/index.js";
import { canonicalPath, resolveProjectRelativePath } from "../loader/resolve-specifier.js";
import { normalizePortablePath, normalizeTextLineEndings } from "../shared/path-guard.js";

const IMPORT_SPECIFIER_RE =
  /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|require\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

const MAX_GRAPH_FILES = 500;

interface StatHashCacheEntry {
  readonly size: number;
  readonly mtimeMs: number;
  readonly sha256: string;
}

const fileDigestCache = new Map<string, StatHashCacheEntry>();

export interface TransitiveDependencyResult {
  readonly files: readonly { readonly path: string; readonly sha256: string; readonly size: number; readonly mtimeMs: number }[];
  readonly dependencyHash: string;
}

export interface MediaDigestResult {
  readonly assetsHash: string;
  readonly digests: ReadonlyMap<string, string>;
}

/** Clears the in-process `(path, size, mtimeMs) -> sha256` memo cache (for tests). */
export function clearDependencyDigestCache(): void {
  fileDigestCache.clear();
}

/** Computes a SHA-256 hex digest using cached `(size, mtimeMs)` fast validation (normalizing CRLF for text sources). */
const TEXT_SOURCE_EXT_RE = /\.(?:[cm]?[tj]sx?|json|svg|srt|vtt|ass|txt)$/i;
const JS_TS_SOURCE_EXT_RE = /\.(?:[cm]?[tj]sx?)$/i;

/** Strips JS/TS line and block comments while keeping string and template literals intact. */
export function stripJsTsComments(source: string): string {
  const out: string[] = [];
  let mode: "code" | "single" | "double" | "template" | "line" | "block" = "code";
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i]!;
    const next = source[i + 1] ?? "";
    if (mode === "line") {
      if (ch === "\n") {
        mode = "code";
        out.push(ch);
      }
      continue;
    }
    if (mode === "block") {
      if (ch === "*" && next === "/") {
        mode = "code";
        i += 1;
      } else if (ch === "\n") {
        out.push("\n");
      }
      continue;
    }
    if (mode === "single" || mode === "double" || mode === "template") {
      out.push(ch);
      if (ch === "\\") {
        if (i + 1 < source.length) {
          out.push(source[i + 1]!);
          i += 1;
        }
        continue;
      }
      if ((mode === "single" && ch === "'") || (mode === "double" && ch === '"') || (mode === "template" && ch === "`")) {
        mode = "code";
      }
      continue;
    }
    if (ch === "/" && next === "/") {
      mode = "line";
      i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      mode = "block";
      i += 1;
      continue;
    }
    if (ch === "'") mode = "single";
    else if (ch === '"') mode = "double";
    else if (ch === "`") mode = "template";
    out.push(ch);
  }
  return out.join("").replace(/[ \t]+$/gm, "").replace(/\n{2,}/g, "\n").trim();
}

export async function hashFileCached(filePath: string): Promise<{ readonly path: string; readonly sha256: string; readonly size: number; readonly mtimeMs: number } | null> {
  const resolved = canonicalPath(filePath);
  const info = await stat(resolved).catch(() => null);
  if (!info || !info.isFile()) return null;

  const cached = fileDigestCache.get(resolved);
  if (cached && cached.size === info.size && cached.mtimeMs === info.mtimeMs) {
    return { path: resolved, sha256: cached.sha256, size: info.size, mtimeMs: info.mtimeMs };
  }

  let sha256: string;
  if (TEXT_SOURCE_EXT_RE.test(resolved)) {
    const rawText = await readFile(resolved, "utf8");
    const eolNormalized = normalizeTextLineEndings(rawText);
    const normalized = JS_TS_SOURCE_EXT_RE.test(resolved) ? stripJsTsComments(eolNormalized) : eolNormalized;
    sha256 = createHash("sha256").update(normalized, "utf8").digest("hex");
  } else {
    const hash = createHash("sha256");
    await new Promise<void>((resolvePromise, reject) => {
      const stream = createReadStream(resolved);
      stream.on("data", (chunk) => hash.update(chunk));
      stream.on("error", reject);
      stream.on("end", () => resolvePromise());
    });
    sha256 = hash.digest("hex");
  }
  fileDigestCache.set(resolved, { size: info.size, mtimeMs: info.mtimeMs, sha256 });
  return { path: resolved, sha256, size: info.size, mtimeMs: info.mtimeMs };
}

function collectModuleRefsFromClip(clip: Clip, baseDir: string, out: Set<string>): void {
  const rec = clip as unknown as Record<string, unknown>;
  if (typeof rec.module === "string" && rec.module.length > 0) {
    const abs = isAbsolute(rec.module) ? rec.module : resolve(baseDir, rec.module);
    if (existsSync(abs)) out.add(canonicalPath(abs));
  }
  if (clip.type === "group" && Array.isArray(clip.children)) {
    for (const child of clip.children) collectModuleRefsFromClip(child as Clip, baseDir, out);
  }
  if ((clip.type === "scene" || clip.type === "component") && clip.timeline?.tracks) {
    for (const t of clip.timeline.tracks) {
      for (const c of t.clips) collectModuleRefsFromClip(c as Clip, baseDir, out);
    }
  }
}

/** Walks all ESM/CJS relative imports reachable from entry files, clip modules, and plugin sources. */
export async function collectTransitiveDependencies(options: {
  readonly entryPaths?: readonly string[];
  readonly composition?: Composition;
  readonly pluginSources?: readonly (string | undefined)[];
  readonly projectRoot?: string;
}): Promise<TransitiveDependencyResult> {
  const root = options.projectRoot ?? process.cwd();
  const seeds = new Set<string>();
  for (const p of options.entryPaths ?? []) {
    if (p && existsSync(p)) seeds.add(canonicalPath(p));
  }
  for (const p of options.pluginSources ?? []) {
    if (p && existsSync(p)) seeds.add(canonicalPath(p));
  }
  if (options.composition) {
    const baseDir = options.entryPaths?.[0] ? dirname(options.entryPaths[0]!) : root;
    for (const track of options.composition.rootTimeline.tracks) {
      for (const clip of track.clips) collectModuleRefsFromClip(clip as Clip, baseDir, seeds);
    }
  }

  const visited = new Set<string>();
  const queue = [...seeds].sort();
  while (queue.length > 0 && visited.size < MAX_GRAPH_FILES) {
    const current = queue.shift()!;
    if (visited.has(current)) continue;
    visited.add(current);
    const source = await readFile(current, "utf8").catch(() => null);
    if (source === null) continue;

    IMPORT_SPECIFIER_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = IMPORT_SPECIFIER_RE.exec(source)) !== null) {
      const spec = match[1] ?? match[2] ?? match[3];
      if (!spec || (!spec.startsWith(".") && !spec.startsWith("/"))) continue;
      const target = resolveProjectRelativePath(current, spec);
      if (target) {
        const canonical = canonicalPath(target);
        if (!visited.has(canonical)) queue.push(canonical);
      }
    }
  }

  const files: Array<{ readonly path: string; readonly sha256: string; readonly size: number; readonly mtimeMs: number }> = [];
  for (const file of [...visited].sort()) {
    const digest = await hashFileCached(file);
    if (digest) files.push(digest);
  }
  const hasher = createHash("sha256");
  const normalizedRoot = canonicalPath(root);
  const portable = files
    .map((f) => ({ key: normalizePortablePath(relative(normalizedRoot, f.path) || f.path), sha256: f.sha256 }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  for (const f of portable) hasher.update(`${f.key}:${f.sha256}\n`);
  return { files, dependencyHash: files.length > 0 ? hasher.digest("hex") : "" };
}

function collectEffectMediaRefs(
  effects: readonly { readonly params?: Readonly<Record<string, unknown>> }[] | undefined,
  out: Set<string>,
): void {
  if (!effects) return;
  for (const effect of effects) {
    const params = effect.params as Record<string, unknown> | undefined;
    if (!params) continue;
    for (const key of ["file", "path", "src"] as const) {
      if (typeof params[key] === "string" && params[key]!.length > 0) out.add(params[key]!);
    }
  }
}

function collectPaintMediaRefs(paint: unknown, out: Set<string>): void {
  if (!paint || typeof paint !== "object") return;
  const rec = paint as Record<string, unknown>;
  if (typeof rec.src === "string" && rec.src.length > 0) out.add(rec.src);
}

function collectClipMediaRefs(clip: Clip, out: Set<string>): void {
  const rec = clip as unknown as Record<string, unknown>;
  if (typeof rec.src === "string" && rec.src.length > 0 && !rec.src.startsWith("procedural://")) {
    out.add(rec.src);
  }
  if (clip.type !== "audio" && clip.type !== "sound" && clip.type !== "tts") {
    const v = clip as VisualClip;
    collectEffectMediaRefs(v.effects, out);
    if ("fill" in v) collectPaintMediaRefs((v as { fill?: unknown }).fill, out);
    if ("color" in v) collectPaintMediaRefs((v as { color?: unknown }).color, out);
    if (v.matte?.source) out.add(v.matte.source);
    if (v.type === "group") {
      for (const child of v.children) collectClipMediaRefs(child as Clip, out);
    }
    if (v.type === "scene" && v.timeline?.tracks) {
      for (const t of v.timeline.tracks) {
        for (const c of t.clips) collectClipMediaRefs(c as Clip, out);
      }
    }
  }
}

function resolveCandidateMediaPath(ref: string, projectRoot: string, mediaDir: string): string | null {
  if (/^(?:data:|https?:\/\/|procedural:\/\/)/i.test(ref)) return null;
  const direct = isAbsolute(ref) ? ref : resolve(projectRoot, ref);
  if (existsSync(direct)) return direct;
  if (!isAbsolute(ref)) {
    const inMedia = resolve(projectRoot, mediaDir, ref);
    if (existsSync(inMedia)) return inMedia;
  }
  return null;
}

/** Fingerprints every media, LUT, skybox, subtitle, and font input once per job. */
export async function collectCompositionMediaDigests(options: {
  readonly composition: Composition;
  readonly fonts?: readonly FontEntry[];
  readonly projectRoot?: string;
  readonly mediaDir?: string;
}): Promise<MediaDigestResult> {
  const projectRoot = options.projectRoot ?? process.cwd();
  const mediaDir = options.mediaDir ?? "media";
  const refs = new Set<string>();

  for (const track of options.composition.rootTimeline.tracks) {
    for (const clip of track.clips) collectClipMediaRefs(clip as Clip, refs);
  }
  if (options.composition.skybox?.src) refs.add(options.composition.skybox.src);
  collectEffectMediaRefs(options.composition.postProcessing?.effects, refs);
  for (const font of options.fonts ?? []) {
    if (font.src) refs.add(font.src);
  }

  const digests = new Map<string, string>();
  const sortedEntries: string[] = [];

  for (const ref of [...refs].sort()) {
    const localPath = resolveCandidateMediaPath(ref, projectRoot, mediaDir);
    if (localPath) {
      const info = await hashFileCached(localPath);
      if (info) {
        const portableRef = normalizePortablePath(ref);
        digests.set(ref, info.sha256);
        digests.set(portableRef, info.sha256);
        digests.set(canonicalPath(localPath), info.sha256);
        digests.set(resolve(localPath), info.sha256);
        sortedEntries.push(`${portableRef}=${info.sha256}`);
        continue;
      }
    }
    if (/^(?:data:|https?:\/\/)/i.test(ref)) {
      const uriHash = createHash("sha256").update(ref).digest("hex");
      digests.set(ref, uriHash);
      sortedEntries.push(`${ref}=${uriHash}`);
    }
  }

  const hasher = createHash("sha256");
  for (const entry of sortedEntries) hasher.update(`${entry}\n`);
  return {
    assetsHash: sortedEntries.length > 0 ? hasher.digest("hex") : "",
    digests,
  };
}

export interface MediaFingerprint {
  readonly src: string;
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly modifiedMs: number;
}

export interface FontIdentitySource {
  readonly family: string;
  readonly src: string;
  readonly kind: string;
  readonly resolvedPath?: string;
  readonly weight?: number | string;
  readonly style?: string;
}

/** Computes a SHA-256 fingerprint and stat metadata for one media asset file. */
export async function fingerprintMediaFile(path: string): Promise<MediaFingerprint> {
  const info = await stat(path);
  const cached = await hashFileCached(path);
  if (cached) {
    return { src: normalizePortablePath(path), sha256: cached.sha256, sizeBytes: cached.size, modifiedMs: cached.mtimeMs };
  }
  const hash = createHash("sha256");
  await new Promise<void>((resolvePromise, reject) => {
    const stream = createReadStream(path);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolvePromise());
  });
  return { src: path, sha256: hash.digest("hex"), sizeBytes: info.size, modifiedMs: info.mtimeMs };
}

/** Computes canonical sorted metadata digests for registered project fonts. */
export async function fingerprintFonts(
  fonts: readonly FontIdentitySource[],
): Promise<readonly Record<string, unknown>[]> {
  const sorted = [...fonts].sort((left, right) => {
    const fam = left.family < right.family ? -1 : left.family > right.family ? 1 : 0;
    if (fam !== 0) return fam;
    const src = left.src < right.src ? -1 : left.src > right.src ? 1 : 0;
    if (src !== 0) return src;
    return left.kind < right.kind ? -1 : left.kind > right.kind ? 1 : 0;
  });
  const entries: Record<string, unknown>[] = [];
  for (const font of sorted) {
    entries.push({
      family: font.family,
      src: normalizePortablePath(font.src),
      kind: font.kind,
      weight: font.weight ?? null,
      style: font.style ?? null,
      sha256: font.resolvedPath ? (await fingerprintMediaFile(font.resolvedPath)).sha256 : null,
    });
  }
  return entries;
}
