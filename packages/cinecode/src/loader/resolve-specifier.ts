import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const EXTENSIONLESS_FILE_EXTS = [".ts", ".mts", ".cts", ".js", ".mjs", ".cjs", ".json"] as const;
const DIRECTORY_INDEX_EXTS = [".ts", ".mts", ".cts", ".js", ".mjs", ".cjs"] as const;

let cachedPkgRoot: string | null = null;
let cachedPkgExports: Record<string, unknown> | null = null;

export function canonicalPath(filePath: string): string {
  const abs = resolve(filePath);
  if (existsSync(abs)) {
    try {
      return realpathSync(abs);
    } catch {
      return abs;
    }
  }
  return abs;
}

function foldCase(filePath: string): string {
  return process.platform === "win32" || process.platform === "darwin" ? filePath.toLowerCase() : filePath;
}

export function isInsideDir(rootDir: string, targetPath: string): boolean {
  const rel = relative(foldCase(canonicalPath(rootDir)), foldCase(canonicalPath(targetPath)));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

export function isInsideNodeModules(filePath: string): boolean {
  return /[\\/]node_modules(?:[\\/]|$)/.test(filePath);
}

function isRegularFile(filePath: string): boolean {
  try {
    return existsSync(filePath) && statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function replaceExt(filePath: string, nextExt: string): string {
  const current = extname(filePath);
  return current ? `${filePath.slice(0, -current.length)}${nextExt}` : `${filePath}${nextExt}`;
}

export function splitSpecifier(specifier: string): { readonly rawPath: string; readonly suffix: string } {
  const idx = specifier.search(/[?#]/);
  if (idx === -1) return { rawPath: specifier, suffix: "" };
  return { rawPath: specifier.slice(0, idx), suffix: specifier.slice(idx) };
}

export function resolveProjectRelativePath(parentFile: string, specifier: string): string | null {
  if (!specifier.startsWith("./") && !specifier.startsWith("../") && specifier !== "." && specifier !== "..") {
    return null;
  }
  const { rawPath } = splitSpecifier(specifier);
  const base = resolve(dirname(parentFile), rawPath);

  if (isRegularFile(base)) return base;

  const ext = extname(rawPath).toLowerCase();
  if (ext === ".js") {
    for (const candidateExt of [".ts", ".tsx"]) {
      const candidate = replaceExt(base, candidateExt);
      if (isRegularFile(candidate)) return candidate;
    }
  } else if (ext === ".mjs") {
    const candidate = replaceExt(base, ".mts");
    if (isRegularFile(candidate)) return candidate;
  } else if (ext === ".cjs") {
    const candidate = replaceExt(base, ".cts");
    if (isRegularFile(candidate)) return candidate;
  }

  if (!rawPath.endsWith("/") && !rawPath.endsWith("\\")) {
    for (const candidateExt of EXTENSIONLESS_FILE_EXTS) {
      const candidate = `${base}${candidateExt}`;
      if (isRegularFile(candidate)) return candidate;
    }
  }

  for (const candidateExt of DIRECTORY_INDEX_EXTS) {
    const candidate = join(base, `index${candidateExt}`);
    if (isRegularFile(candidate)) return candidate;
  }

  return null;
}

function loadPackageExports(): { readonly pkgRoot: string; readonly exportsMap: Record<string, unknown> } | null {
  if (cachedPkgRoot && cachedPkgExports) {
    return { pkgRoot: cachedPkgRoot, exportsMap: cachedPkgExports };
  }
  let dir = import.meta.dirname ?? dirname(fileURLToPath(import.meta.url));
  while (true) {
    const pkgPath = join(dir, "package.json");
    if (existsSync(pkgPath)) {
      try {
        const parsed = JSON.parse(readFileSync(pkgPath, "utf8")) as { name?: string; exports?: Record<string, unknown> };
        if (parsed.name === "cinecode" && parsed.exports) {
          cachedPkgRoot = dir;
          cachedPkgExports = parsed.exports;
          return { pkgRoot: dir, exportsMap: parsed.exports };
        }
      } catch {
        // Note: unreadable ancestor package.json is ignored while climbing to cinecode root
      }
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function extractImportTarget(entry: unknown): string | null {
  if (typeof entry === "string") return entry;
  if (entry && typeof entry === "object" && !Array.isArray(entry)) {
    const rec = entry as Record<string, unknown>;
    if (typeof rec.import === "string") return rec.import;
    if (typeof rec.default === "string") return rec.default;
  }
  return null;
}

export function resolveCinecodeFallback(specifier: string): string | null {
  if (specifier !== "cinecode" && !specifier.startsWith("cinecode/")) return null;
  const pkg = loadPackageExports();
  if (!pkg) return null;
  const subpath = specifier === "cinecode" ? "." : `./${specifier.slice("cinecode/".length)}`;
  const target = extractImportTarget(pkg.exportsMap[subpath]);
  if (!target) return null;
  const direct = resolve(pkg.pkgRoot, target);
  if (isRegularFile(direct)) return direct;
  if (target.startsWith("./dist/esm/")) {
    const testFallback = resolve(pkg.pkgRoot, target.replace("./dist/esm/", "./dist-test/"));
    if (isRegularFile(testFallback)) return testFallback;
  }
  return null;
}
