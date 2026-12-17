import { readFile } from "node:fs/promises";
import { isAbsolute, resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { assertPathInsideRoot } from "./paths.js";
import type { MediaMetadata, MediaCache } from "./cache.js";
import { inspectMedia, getMediaType, isSupportedVideoExtension, isSupportedImageExtension, isSupportedAudioExtension } from "./inspector.js";
import { resolveMediaSource } from "../extensions/index.js";
import { recordDegradation } from "../errors/degradations.js";
import { MediaIndex } from "./catalog.js";
import { createError, ErrorCode, isCinecodeError } from "../errors/index.js";
import type { MainManifest, Composition } from "../core/types/index.js";

export interface ResolveContext {
  readonly compositionPath: string;
  readonly projectRoot: string;
  readonly cache: MediaCache;
}

export interface MediaProbe {
  readonly duration?: number;
  readonly width?: number;
  readonly height?: number;
  readonly mimeType?: string;
  readonly sizeBytes?: number;
}

export interface MediaResolver {
  readonly name: string;
  resolve(uri: string, context: ResolveContext): Promise<ArrayBuffer>;
  canResolve(uri: string): boolean;
  probe?(uri: string, context: ResolveContext): Promise<MediaProbe>;
}

export interface ResolverFetchOptions {
  readonly headers?: Readonly<Record<string, string>>;
  readonly signal?: AbortSignal;
}

export function toArrayBuffer(buffer: Buffer): ArrayBuffer {
  const copy = new Uint8Array(buffer.byteLength);
  copy.set(buffer);
  return copy.buffer;
}

export class FileSystemMediaResolver implements MediaResolver {
  readonly name = "filesystem";

  canResolve(uri: string): boolean {
    return (
      uri.startsWith("file://") ||
      (!/^[a-z][a-z0-9+.-]*:\/\//i.test(uri) && !uri.startsWith("data:"))
    );
  }

  async resolve(uri: string, context: ResolveContext): Promise<ArrayBuffer> {
    const candidate = uri.startsWith("file://")
      ? fileURLToPath(uri)
      : isAbsolute(uri)
        ? uri
        : resolve(context.projectRoot, uri);
    const safePath = assertPathInsideRoot(context.projectRoot, candidate, "media");
    return toArrayBuffer(await readFile(safePath));
  }
}

export class ResolverChain {
  private readonly resolvers: MediaResolver[] = [];
  private readonly fallbackResolver: MediaResolver = new FileSystemMediaResolver();

  constructor(resolvers: readonly MediaResolver[] = []) {
    this.resolvers.push(...resolvers);
  }

  add(resolver: MediaResolver): void {
    const existing = this.resolvers.findIndex((entry) => entry.name === resolver.name);
    if (existing >= 0) this.resolvers.splice(existing, 1);
    this.resolvers.push(resolver);
  }

  prepend(resolver: MediaResolver): void {
    const existing = this.resolvers.findIndex((entry) => entry.name === resolver.name);
    if (existing >= 0) this.resolvers.splice(existing, 1);
    this.resolvers.unshift(resolver);
  }

  remove(name: string): boolean {
    const index = this.resolvers.findIndex((entry) => entry.name === name);
    if (index < 0) return false;
    this.resolvers.splice(index, 1);
    return true;
  }

  list(): readonly MediaResolver[] {
    return [...this.resolvers, this.fallbackResolver];
  }

  canResolve(uri: string): boolean {
    return this.findResolver(uri) !== undefined;
  }

  async resolve(uri: string, context: ResolveContext): Promise<ArrayBuffer> {
    const resolver = this.findResolver(uri);
    if (!resolver) throw createError(ErrorCode.CC2001, { path: uri }, { location: { file: uri } });
    return resolver.resolve(uri, context);
  }

  async probe(uri: string, context: ResolveContext): Promise<MediaProbe> {
    const resolver = this.findResolver(uri);
    if (!resolver?.probe) return {};
    return resolver.probe(uri, context);
  }

  async resolveToFile(uri: string, context: ResolveContext): Promise<string> {
    const cachedPath = context.cache.remoteFilePath(uri);
    const cached = await context.cache.getRemote(uri);
    if (cached) return cachedPath;
    const buffer = Buffer.from(await this.resolve(uri, context));
    return context.cache.setRemote(uri, buffer);
  }

  private findResolver(uri: string): MediaResolver | undefined {
    return this.resolvers.find((resolver) => resolver.canResolve(uri))
      ?? (this.fallbackResolver.canResolve(uri) ? this.fallbackResolver : undefined);
  }
}

let defaultChain: ResolverChain | null = null;

export function getMediaResolverChain(): ResolverChain {
  if (!defaultChain) defaultChain = new ResolverChain([]);
  return defaultChain;
}

export function setMediaResolverChain(chain: ResolverChain | null): void {
  defaultChain = chain;
}

export function addMediaResolverToChain(resolver: MediaResolver): void {
  getMediaResolverChain().prepend(resolver);
}

export interface ResolverOptions {
  sourceDir: string;
  mediaDir?: string;
  projectRoot?: string;
  allowCoLocatedMedia?: boolean;
  cache: MediaCache;
  cloudMedia?: readonly { url: string; name?: string; sha256?: string }[];
  ignore?: (relativePath: string) => boolean;
  manifest?: MainManifest | null;
  compositions?: readonly Composition[];
}

export interface ResolvedMedia {
  readonly path: string;
  readonly name: string;
  readonly type: "video" | "image" | "audio";
  readonly metadata: MediaMetadata;
}

export interface MediaResolutionError extends Error {
  readonly code: "CC2001" | "CC2002" | "CC2003";
  readonly suggestions?: string[];
}

export class MediaResolutionErrorImpl extends Error {
  readonly code: "CC2001" | "CC2002" | "CC2003";
  readonly severity = "error" as const;
  readonly suggestions?: string[];
  readonly location?: { file: string };
  readonly fixHint?: string;

  constructor(
    code: "CC2001" | "CC2002" | "CC2003",
    message: string,
    suggestions?: string[],
    path?: string,
  ) {
    super(message);
    this.name = "MediaResolutionError";
    this.code = code;
    this.suggestions = suggestions;
    this.location = path ? { file: path } : undefined;
    this.fixHint = code === "CC2001" ? "Verify the resolved path exists; run `cinecode media list`." : "Check the file with `ffmpeg -i <file>` and re-export it if corrupted.";
  }
}

export class MediaCatalog {
  readonly index: MediaIndex;
  private readonly sourceDir: string;
  private readonly cache: MediaCache;
  private readonly cloudMedia: readonly { url: string; name?: string; sha256?: string }[];

  constructor(options: ResolverOptions) {
    this.sourceDir = resolve(options.sourceDir);
    this.cache = options.cache;
    this.cloudMedia = options.cloudMedia ?? [];
    this.index = new MediaIndex({
      mediaDir: options.mediaDir ?? options.sourceDir,
      sourceDir: options.sourceDir,
      projectRoot: options.projectRoot ?? options.sourceDir,
      allowCoLocatedMedia: options.allowCoLocatedMedia,
      cache: options.cache,
      cloudMedia: options.cloudMedia,
      ignore: options.ignore,
      manifest: options.manifest,
      compositions: options.compositions,
    });
  }

  async initialize(): Promise<void> {
    await this.index.initialize();
  }

  async resolve(name: string, _position?: { file: string; line: number; column: number }): Promise<ResolvedMedia> {
    if (/^(https?|s3|gs):\/\//i.test(name)) {
      const chain = getMediaResolverChain();
      try {
        const path = await chain.resolveToFile(name, {
          compositionPath: this.sourceDir,
          projectRoot: this.sourceDir,
          cache: this.cache,
        });
        const type = getMediaType(path);
        if (type === "unknown") {
          throw new MediaResolutionErrorImpl("CC2002", `Unsupported remote format: ${name}`, undefined, name);
        }
        const metadata = await inspectMedia(path, { cache: this.cache, sourceDir: this.sourceDir });
        return { path, name: basename(path), type, metadata };
      } catch (error) {
        if (error instanceof MediaResolutionErrorImpl) throw error;
        throw new MediaResolutionErrorImpl(
          "CC2003",
          `Failed to resolve remote media "${name}": ${error instanceof Error ? error.message : String(error)}`,
          undefined,
          name,
        );
      }
    }

    // Registered media sources get first refusal before the local lookup fails
    const source = resolveMediaSource(name);
    if (source) {
      const resolution = await source.resolve(name);
      const type = getMediaType(resolution.path);
      if (type !== "unknown") {
        try {
          const metadata = await inspectMedia(resolution.path, { cache: this.cache, sourceDir: this.sourceDir });
          return { path: resolution.path, name: resolution.name ?? basename(resolution.path), type, metadata };
        } catch (error) {
          throw new MediaResolutionErrorImpl(
            "CC2003",
            `Unreadable or corrupt file: ${resolution.path}. ${error instanceof Error ? error.message : String(error)}`,
            undefined,
            resolution.path,
          );
        }
      }
    }

    try {
      return await this.index.resolveMedia(name);
    } catch (error) {
      if (isCinecodeError(error)) throw error;
      throw new MediaResolutionErrorImpl("CC2001", `Media file not found: "${name}"`, undefined, resolve(this.sourceDir, name));
    }
  }

  async listMedia(): Promise<ResolvedMedia[]> {
    const results: ResolvedMedia[] = [];
    for (const entry of this.index.list()) {
      if (!entry.exists) continue;
      const type = getMediaType(entry.absolutePath);
      if (type === "unknown") continue;

      try {
        const metadata = await inspectMedia(entry.absolutePath, { cache: this.cache, sourceDir: this.sourceDir });
        results.push({
          path: entry.absolutePath,
          name: entry.name,
          type,
          metadata,
        });
      } catch (error) {
        recordDegradation({
          code: "CC2004",
          what: "media file omitted from listing",
          reason: error instanceof Error ? error.message : String(error),
          input: entry.absolutePath,
          instead: "the file is skipped in `media:list` until it becomes readable",
        });
      }
    }
    return results;
  }

  getCloudMedia(): readonly { url: string; name?: string; sha256?: string }[] {
    return this.cloudMedia;
  }
}

export function createMediaResolver(options: ResolverOptions): MediaCatalog {
  return new MediaCatalog(options);
}

export function isVideoExtension(ext: string): boolean {
  return isSupportedVideoExtension(ext);
}

export function isImageExtension(ext: string): boolean {
  return isSupportedImageExtension(ext);
}

export function isAudioExtension(ext: string): boolean {
  return isSupportedAudioExtension(ext);
}