import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import prompts from "prompts";
import { upsertAgentBootloader } from "../../agent/bootloader.js";
import { installProjectBinaries } from "../../binary/installer.js";
import { CONFIG_FILENAMES } from "../../config/project.js";
import { RESOLUTION_DIMENSIONS } from "../../config/zod-schema.js";
import { FRAMEWORK_RANGE } from "../../contracts.js";
import { createError, ErrorCode } from "../../errors/index.js";
import { runReport } from "../output/run-report.js";
import { CancellationSignal } from "../../errors/exit-codes.js";
import { UsageError } from "../../errors/usage-error.js";
import { verifyScaffold } from "./create-verify.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ENTRY_FILENAMES = ["main.ts", "main.js", "main.mts", "main.mjs"] as const;
const PACKAGE_NAME_RULE = "lowercase letters, digits, and single hyphens; must start with a letter or digit and be at most 214 characters";
const RESOLUTION_PRESETS: Record<string, string> = Object.fromEntries(
  Object.entries(RESOLUTION_DIMENSIONS).map(([id, size]) => [id, `${size.width}x${size.height}`]),
);

/** Resolves the create-cinecode scaffold binary locally first; rejects implicit online npx fallback offline. */
export function resolveScaffoldRunner(options: {
  readonly allowNpx?: boolean;
  readonly disableLocal?: boolean;
} = {}): { cmd: string; baseArgs: string[] } {
  if (!options.disableLocal) {
    if (process.env.CINECODE_SCAFFOLD_BIN && existsSync(process.env.CINECODE_SCAFFOLD_BIN)) {
      return { cmd: process.execPath, baseArgs: [process.env.CINECODE_SCAFFOLD_BIN] };
    }
    try {
      const req = createRequire(import.meta.url);
      const pkgJson = req.resolve("create-cinecode/package.json");
      const pkg = JSON.parse(readFileSync(pkgJson, "utf8")) as Record<string, unknown>;
      const binMap = pkg.bin as Record<string, string> | string | undefined;
      const binRel = typeof binMap === "string" ? binMap : binMap?.["create-cinecode"];
      if (binRel) {
        const binPath = resolve(dirname(pkgJson), binRel);
        if (existsSync(binPath)) return { cmd: process.execPath, baseArgs: [binPath] };
      }
    } catch {
      // Note: create-cinecode is optional in standalone installs; check workspace fallback below
    }
    const localDistCli = resolve(__dirname, "../../../../../create-cinecode/dist/esm/cli.js");
    if (existsSync(localDistCli)) return { cmd: process.execPath, baseArgs: [localDistCli] };
  }
  if (!options.allowNpx) {
    throw createError(
      ErrorCode.CC7004,
      { reason: "create-cinecode package is not installed locally and offline mode blocked network npx fallback." },
      { fixHint: "Install create-cinecode locally or pass --allow-npx to permit downloading via npx." },
    );
  }
  const npx = process.platform === "win32" ? "npx.cmd" : "npx";
  return { cmd: npx, baseArgs: ["--yes", `create-cinecode@${FRAMEWORK_RANGE}`] };
}

function hasCinecodeMarker(dir: string): boolean {
  if (existsSync(resolve(dir, ".cinecode"))) return true;
  const pkgPath = resolve(dir, "package.json");
  if (!existsSync(pkgPath)) return false;
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { dependencies?: Record<string, unknown>; devDependencies?: Record<string, unknown> };
    return Boolean(pkg.dependencies?.cinecode || pkg.devDependencies?.cinecode);
  } catch {
    return false;
  }
}

function findAncestorConfig(startDir: string): string | null {
  let current = resolve(startDir);
  while (true) {
    for (const name of CONFIG_FILENAMES) {
      const candidate = resolve(current, name);
      if (existsSync(candidate)) return candidate;
    }
    const entry = ENTRY_FILENAMES.map((name) => resolve(current, name)).find((p) => existsSync(p));
    if (entry && hasCinecodeMarker(current)) return entry;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
}

function getBlockingFiles(targetDir: string): string[] {
  const blocking: string[] = [];
  if (!existsSync(targetDir)) return blocking;
  try {
    for (const entry of readdirSync(targetDir, { withFileTypes: true })) {
      if (entry.name !== ".git") blocking.push(entry.name);
    }
  } catch {
    // Note: unreadable target directory is handled by downstream scaffold checks
  }
  return blocking;
}

/** Lowercase, spaces and underscores become hyphens, other invalid runs are removed. */
export function slugifyPackageName(value: string): string {
  const slug = value.trim().toLowerCase().replace(/[\s_]+/g, "-").replace(/[^a-z0-9]+/g, "-").replace(/-{2,}/g, "-").replace(/^-+|-+$/g, "");
  if (!/^[a-z0-9][a-z0-9-]{0,213}$/.test(slug)) {
    throw new UsageError(`Invalid project name "${value}": expected ${PACKAGE_NAME_RULE}.`);
  }
  return slug;
}

function resolveResolution(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const preset = RESOLUTION_PRESETS[value.toLowerCase()];
  if (preset) return preset;
  if (/^\d+x\d+$/.test(value)) return value;
  throw new UsageError(`Invalid resolution "${value}": expected WIDTHxHEIGHT or one of ${Object.keys(RESOLUTION_PRESETS).join(", ")}.`);
}

export interface CreateCommandOptions {
  readonly ts?: boolean;
  readonly js?: boolean;
  readonly yes?: boolean;
  readonly name?: string;
  readonly template?: string;
  readonly fps?: number | string;
  readonly resolution?: string;
  readonly pm?: "pnpm" | "npm" | "yarn" | "bun";
  readonly installBinaries?: boolean;
  readonly noGit?: boolean;
  readonly localLink?: boolean;
  readonly skipInstall?: boolean;
  readonly force?: boolean;
  readonly dryRun?: boolean;
  readonly allowNpx?: boolean;
  readonly verbose?: boolean;
}

export async function createCommand(directory?: string, opts: CreateCommandOptions = {}): Promise<void> {
  if (opts.ts && opts.js) {
    throw new UsageError("Conflicting flags: --ts and --js cannot be used together.");
  }
  const projectName = opts.name ? slugifyPackageName(opts.name) : undefined;
  const resolution = resolveResolution(opts.resolution);
  if (opts.template === "javascript" && opts.ts) {
    throw new UsageError('Conflicting flags: --ts and template "javascript" cannot be used together.');
  }
  if (opts.template === "typescript" && opts.js) {
    throw new UsageError('Conflicting flags: --js and template "typescript" cannot be used together.');
  }

  let targetDir = directory;
  let useJs = opts.js === true || opts.template === "javascript";
  let skipInstall = opts.skipInstall;
  const isInteractive = !opts.yes && !runReport.isMachine() && Boolean(process.stdin.isTTY && process.stderr.isTTY);

  if (isInteractive) {
    const questions: prompts.PromptObject[] = [];
    if (!targetDir) {
      questions.push({ type: "text", name: "dir", message: "Target directory:", initial: "cinecode-project" });
    }
    if (!opts.ts && !opts.js && !opts.template) {
      questions.push({
        type: "select",
        name: "language",
        message: "Template language:",
        choices: [{ title: "TypeScript", value: "typescript" }, { title: "JavaScript", value: "javascript" }],
        initial: 0,
      });
    }
    if (skipInstall === undefined) {
      questions.push({ type: "confirm", name: "install", message: "Install dependencies?", initial: true });
    }
    if (questions.length > 0) {
      const response = await prompts(questions, { onCancel: () => { throw new CancellationSignal("init cancelled by user"); } });
      if (response.dir) targetDir = response.dir as string;
      if (response.language) useJs = response.language === "javascript";
      if (response.install !== undefined) skipInstall = !(response.install as boolean);
    }
  }

  const target = resolve(targetDir || "cinecode-project");
  const ancestorConfig = findAncestorConfig(target);
  if (ancestorConfig) {
    throw createError(ErrorCode.CC1003, {
      key: "target directory",
      path: target,
      reason: `Cannot scaffold inside an existing Cinecode project: found config at ${ancestorConfig}. Scaffold in an isolated directory.`,
    });
  }
  const blocking = getBlockingFiles(target);
  if (blocking.length > 0 && !opts.force) {
    throw createError(ErrorCode.CC1003, {
      key: "target directory",
      path: target,
      reason: `Target directory is not empty. Blocking files: ${blocking.join(", ")}. Use --force to proceed.`,
    });
  }

  const runner = resolveScaffoldRunner({ allowNpx: opts.allowNpx === true });
  const args = [...runner.baseArgs, target, useJs ? "--js" : "--ts"];
  const noGit = opts.noGit === true;
  if (projectName) args.push("--name", projectName);
  if (opts.template) args.push("--template", opts.template);
  if (opts.fps) args.push("--fps", String(opts.fps));
  if (resolution) args.push("--resolution", resolution);
  if (opts.pm) args.push("--pm", opts.pm);
  if (opts.installBinaries && !skipInstall) args.push("--install-binaries");
  if (noGit) args.push("--no-git");
  if (opts.localLink) args.push("--local-link");
  if (skipInstall) args.push("--skip-install");
  if (opts.force) args.push("-f");
  if (opts.dryRun) args.push("--dry-run");
  if (opts.verbose) args.push("-v");

  const captureStdout = opts.dryRun === true || runReport.isMachine();
  const result = spawnSync(runner.cmd, args, {
    stdio: ["ignore", captureStdout ? "pipe" : "inherit", runReport.isMachine() ? "pipe" : "inherit"],
    cwd: process.cwd(),
    encoding: "utf8",
  });
  if (result.error) {
    throw createError(ErrorCode.CC7004, { reason: `create-cinecode could not start: ${result.error.message}` }, { cause: result.error });
  }
  if (result.status !== 0) {
    throw createError(ErrorCode.CC7004, { reason: `create-cinecode exited with ${result.status ?? "no status"}` });
  }
  const scaffoldOutput = captureStdout ? String(result.stdout ?? "") : "";
  const plannedFiles = opts.dryRun
    ? scaffoldOutput.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.startsWith("write ")).map((line) => line.slice(6).trim())
    : [];
  if (opts.dryRun && !runReport.isMachine() && scaffoldOutput.trim().length > 0) {
    runReport.diagnostic(scaffoldOutput.trimEnd());
  }
  if (!opts.dryRun) {
    if (!existsSync(resolve(target, "AGENTS.md"))) {
      upsertAgentBootloader(target);
    }
    runReport.artifact({ kind: "project", path: target, units: 1, unit: "directory" });
  }

  let installedBinaries: unknown;
  if (!opts.dryRun && opts.installBinaries && skipInstall) {
    installedBinaries = await installProjectBinaries({ projectRoot: target });
  }

  const verification = await verifyScaffold(target, !opts.dryRun, noGit);
  runReport.result({
    directory: target,
    created: opts.dryRun ? undefined : target,
    name: projectName,
    template: opts.template,
    pm: opts.pm,
    ...(installedBinaries !== undefined ? { installedBinaries } : {}),
    dryRun: opts.dryRun === true,
    files: opts.dryRun ? plannedFiles : undefined,
    ...verification,
  });
}
