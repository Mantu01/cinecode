import { existsSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { WorkerOptions } from "node:worker_threads";

export function resolveWorkerPreloadPath(): string | null {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidate = resolve(here, "../loader/preload.js");
  return existsSync(candidate) ? candidate : null;
}

export function buildWorkerSpawnOptions(projectRoot: string, mediaDir: string): WorkerOptions {
  const resolvedRoot = resolve(projectRoot);
  const resolvedMedia = isAbsolute(mediaDir) ? resolve(mediaDir) : resolve(resolvedRoot, mediaDir);
  const preload = resolveWorkerPreloadPath();
  return {
    execArgv: preload ? ["--import", pathToFileURL(preload).href] : [],
    env: {
      ...process.env,
      CINECODE_PROJECT_ROOT: resolvedRoot,
      CINECODE_MEDIA_DIR: resolvedMedia,
    },
  };
}
