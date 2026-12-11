import { statSync } from "node:fs";
import { delimiter, extname, join } from "node:path";

export interface PathScanOptions {
  readonly pathEnv?: string;
  readonly pathextEnv?: string;
  readonly platform?: NodeJS.Platform;
  readonly isExecutable?: (filePath: string) => boolean;
  readonly isFile?: (filePath: string) => boolean;
}

/** Pure-Node PATH/PATHEXT scan avoiding `where`/`which` process spawns. */
export function scanSystemPathForExecutable(
  kind: string,
  options: PathScanOptions = {},
): string | null {
  const platform = options.platform ?? process.platform;
  const pathValue = options.pathEnv ?? process.env.PATH ?? "";
  if (!pathValue) return null;

  const isWin = platform === "win32";
  const pathSep = isWin ? ";" : ":";
  const dirs = pathValue.split(pathSep.length === 1 ? pathSep : delimiter).map((d) => d.trim()).filter(Boolean);
  if (dirs.length === 0) return null;

  const hasExt = extname(kind) !== "";
  const pathextRaw = options.pathextEnv ?? process.env.PATHEXT ?? ".EXE;.CMD;.BAT;.COM";
  const exts = isWin
    ? (hasExt
        ? [""]
        : Array.from(new Set(
            pathextRaw
              .split(";")
              .map((e) => e.trim())
              .filter(Boolean)
              .flatMap((e) => [e, e.toLowerCase(), e.toUpperCase()]),
          )))
    : [""];

  const checkFile = options.isFile ?? ((candidate: string) => statSync(candidate).isFile());
  const checkExec = options.isExecutable ?? (() => true);
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = join(dir, `${kind}${ext}`);
      try {
        if (!checkFile(candidate)) continue;
        if (checkExec(candidate)) return candidate;
      } catch {
        // Note: continue scanning remaining PATH entries
      }
    }
  }
  return null;
}
