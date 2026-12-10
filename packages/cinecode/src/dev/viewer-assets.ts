import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isPathInside, resolveRealPathOrAncestor } from "../media/paths.js";

const currentDir = dirname(fileURLToPath(import.meta.url));

const MIME_TYPES: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

/** Resolves the Studio viewer directory from built dist/viewer or source src/dev/static. */
export function resolveViewerDir(): string {
  const candidates = [
    resolve(currentDir, "..", "..", "viewer"),
    resolve(currentDir, "..", "..", "dist", "viewer"),
    resolve(currentDir, "static"),
    resolve(currentDir, "..", "..", "src", "dev", "static"),
    resolve(currentDir, "..", "src", "dev", "static"),
  ];
  for (const dir of candidates) {
    if (existsSync(join(dir, "index.html"))) return dir;
  }
  return join(currentDir, "static");
}

const viewerDir = resolveViewerDir();

export interface ViewerDocument {
  readonly html: string;
  readonly nonce: string;
  readonly headers: Record<string, string>;
}

/** Returns Studio index HTML with per-response CSP nonce and hardened headers. */
export function getViewerDocument(dir: string = viewerDir): ViewerDocument {
  const nonce = randomBytes(16).toString("base64");
  const indexPath = join(dir, "index.html");
  let rawHtml = "<!doctype html><html><head><title>Cinecode</title></head><body>Viewer asset not found</body></html>";
  try {
    rawHtml = readFileSync(indexPath, "utf-8");
  // Note: handled: best-effort operation; fallback HTML returned if missing
  } catch {
    // Note: Fallback if missing
  }

  const html = rawHtml.replace(/\{\{NONCE\}\}/g, nonce);
  const csp = `default-src 'self'; img-src 'self' data: blob:; media-src 'self' data: blob:; style-src 'self' 'nonce-${nonce}'; script-src 'self' 'nonce-${nonce}'; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'none'; form-action 'none'`;

  const headers: Record<string, string> = {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": csp,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-cache, no-store, must-revalidate",
  };

  return { html, nonce, headers };
}

/** Serves nested static viewer assets while blocking path traversal outside viewerDir. */
export function getViewerAsset(
  filename: string,
  dir: string = viewerDir,
): { readonly content: Buffer; readonly contentType: string } | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(filename.split(/[?#]/)[0] ?? "");
  } catch {
    return null;
  }
  const normalized = decoded.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalized || normalized.includes("\0")) return null;
  const segments = normalized.split("/");
  if (segments.some((seg) => seg === "" || seg === "." || seg === "..")) return null;

  const rootReal = resolveRealPathOrAncestor(dir);
  const candidate = resolve(rootReal, ...segments);
  const realCandidate = resolveRealPathOrAncestor(candidate);
  if (!isPathInside(rootReal, realCandidate)) return null;
  if (!existsSync(realCandidate)) return null;

  try {
    if (!statSync(realCandidate).isFile()) return null;
    const content = readFileSync(realCandidate);
    const contentType = MIME_TYPES[extname(realCandidate).toLowerCase()] ?? "application/octet-stream";
    return { content, contentType };
  // Note: handled: unreadable or missing viewer asset maps to 404
  } catch {
    return null;
  }
}
