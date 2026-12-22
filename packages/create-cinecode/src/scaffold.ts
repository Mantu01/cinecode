import { Command } from "commander";
import { accessSync, constants, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, relative, resolve } from "node:path";
import { isTargetBootloaderOptedOut, mergeBootloaderContent } from "./bootloader.js";
import { __dirname } from "./meta.js";
import { detectPackageManager, getInstallCommand, getRunCommand } from "./detect-pm.js";
import type { PackageManager } from "./detect-pm.js";
import { selectLanguage } from "./prompt.js";
import type { Language } from "./prompt.js";
import {
  availableTemplates,
  checkTargetDir,
  findAncestorConfig,
  FRAMEWORK_RANGE,
  generateScaffoldPlan,
  getBlockingFiles,
  isPresetTemplate,
  resolveCinecodeDep,
  slugifyPackageName,
  TEMPLATE_PRESETS,
  type FilePlan,
  type ScaffoldOptions,
  type ScaffoldPlan,
  type TemplatePreset,
} from "./scaffold-plan.js";

export {
  availableTemplates,
  findAncestorConfig,
  FRAMEWORK_RANGE,
  generateScaffoldPlan,
  getBlockingFiles,
  resolveCinecodeDep,
  slugifyPackageName,
  TEMPLATE_PRESETS,
  type FilePlan,
  type ScaffoldOptions,
  type ScaffoldPlan,
  type TemplatePreset,
};

const VALID_PMS = ["pnpm", "npm", "bun", "yarn"] as const;

export const CREATE_CINECODE_VERSION = JSON.parse(
  readFileSync(resolve(__dirname, "../../package.json"), "utf8"),
).version;

async function executePlan(plan: ScaffoldPlan, options: ScaffoldOptions): Promise<void> {
  const { targetDir, verbose } = options;

  for (const file of plan.files) {
    const relPath = relative(process.cwd(), file.path);
    const isAgentsMd = basename(file.path) === "AGENTS.md";
    if (isAgentsMd && isTargetBootloaderOptedOut(targetDir)) {
      continue;
    }
    let content = file.content;
    if (isAgentsMd && existsSync(file.path)) {
      content = mergeBootloaderContent(readFileSync(file.path, "utf8"), file.content);
    }
    if (verbose) console.log(`write ${relPath}`);
    mkdirSync(dirname(file.path), { recursive: true });
    writeFileSync(file.path, content, "utf-8");
  }
  mkdirSync(resolve(targetDir, ".cinecode", "cache"), { recursive: true });

  if (plan.gitInit) {
    if (verbose) console.log("git init");
    const { execSync } = await import("node:child_process");
    try {
      execSync("git init", { cwd: targetDir, stdio: "pipe" });
    } catch {
      console.error("Warning: git is not available; skipping repository initialization.");
    }
  }

  if (plan.gitignoreEntries.length > 0) {
    const gitignorePath = resolve(targetDir, ".gitignore");
    let existingContent = "";
    try {
      accessSync(gitignorePath, constants.R_OK);
      existingContent = readFileSync(gitignorePath, "utf-8");
    } catch {
      void 0;
    }
    const existingEntries = new Set(existingContent.split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
    const newEntries = plan.gitignoreEntries.filter((e) => !existingEntries.has(e));
    if (newEntries.length > 0) {
      let newContent = existingContent;
      if (newContent && !newContent.endsWith("\n")) newContent += "\n";
      if (newContent && existingContent.trim() !== "") newContent += "\n";
      newContent += `# Cinecode\n${newEntries.join("\n")}\n# End Cinecode\n`;
      writeFileSync(gitignorePath, newContent, "utf-8");
      if (verbose) console.log("write .gitignore (updated)");
    }
  }
}

async function installDependencies(targetDir: string, pm: PackageManager, verbose: boolean): Promise<void> {
  const installCmd = getInstallCommand(pm);
  if (verbose) console.log(`run ${installCmd.join(" ")}`);
  const { spawnSync } = await import("node:child_process");
  const cmd = installCmd[0] ?? "npm";
  const binary = process.platform === "win32" && !cmd.endsWith(".cmd") && !cmd.endsWith(".exe") ? `${cmd}.cmd` : cmd;
  const args = installCmd.slice(1);
  const result = spawnSync(binary, args, {
    cwd: targetDir,
    stdio: verbose ? "inherit" : "pipe",
    encoding: "utf8",
  });
  if (result.status !== 0) {
    const fullCmd = `${cmd} ${args.join(" ")}`;
    if (result.stderr) console.error(result.stderr);
    if (result.stdout && !verbose) console.log(result.stdout);
    throw new Error(
      `Dependency installation failed running '${fullCmd}' with exit code ${result.status ?? "unknown"}. ` +
        `Project files are intact. Retry with: cd ${targetDir} && ${fullCmd}`,
    );
  }
}

async function installProjectBinariesPostInstall(targetDir: string, verbose: boolean): Promise<void> {
  const localMain = resolve(targetDir, "node_modules", "cinecode", "dist", "esm", "cli", "main.js");
  const workspaceMain = resolve(__dirname, "../../../cinecode/dist/esm/cli/main.js");
  const cliEntry = existsSync(localMain) ? localMain : existsSync(workspaceMain) ? workspaceMain : null;
  if (!cliEntry) {
    console.warn("Warning: cinecode CLI entry not found; run `cinecode doctor --install-binaries` after installing dependencies.");
    return;
  }
  const { spawnSync } = await import("node:child_process");
  const result = spawnSync(process.execPath, [cliEntry, "doctor", "--install-binaries", "--root", targetDir], {
    cwd: targetDir,
    stdio: verbose ? "inherit" : "pipe",
    encoding: "utf8",
  });
  if (result.status !== 0) {
    if (result.stderr) console.error(result.stderr);
    throw new Error(`Binary installation failed running 'cinecode doctor --install-binaries' (exit ${result.status ?? "unknown"}).`);
  }
}

function printNextSteps(targetDir: string, pm: PackageManager): void {
  const dirName = basename(resolve(targetDir));
  console.log(`\nProject created successfully!\n\nNext steps:\n  cd ${dirName}\n  ${getRunCommand(pm, "dev")}          Start the dev server\n  ${getRunCommand(pm, "render")}       Render the default timeline\n`);
}

async function verifyScaffold(targetDir: string, language: Language, verbose: boolean): Promise<void> {
  const ext = language === "typescript" ? "ts" : "js";
  const manifestPath = resolve(targetDir, `main.${ext}`);
  const pkgPath = resolve(targetDir, "package.json");
  if (!existsSync(pkgPath)) throw new Error(`Scaffold verification failed: package.json missing at ${pkgPath}`);
  let pkg: Record<string, unknown>;
  try {
    pkg = JSON.parse(readFileSync(pkgPath, "utf-8")) as Record<string, unknown>;
  } catch (err) {
    throw new Error("Scaffold verification failed: package.json is invalid JSON", { cause: err });
  }
  const deps = pkg.dependencies as Record<string, string> | undefined;
  if (!deps?.cinecode) throw new Error("Scaffold verification failed: package.json does not declare cinecode dependency");
  if (!existsSync(manifestPath)) throw new Error(`Scaffold verification failed: entry file missing at ${manifestPath}`);
  if (!readFileSync(manifestPath, "utf-8").includes("compose")) {
    throw new Error(`Scaffold verification failed: entry at ${manifestPath} does not use compose()`);
  }
  const expectedFiles = [
    `cinecode.config.${ext}`,
    `cinecode.theme.${ext}`,
    "src/.gitkeep",
    "media/.gitkeep",
    "output/.gitkeep",
    "AGENTS.md",
    "README.md",
    ".gitignore",
  ];
  for (const rel of expectedFiles) {
    const full = resolve(targetDir, rel);
    if (!existsSync(full)) throw new Error(`Scaffold verification failed: expected file missing at ${full}`);
  }
  if (verbose) {
    for (const rel of [`main.${ext}`, "package.json", ...expectedFiles]) console.log(`  verified ${rel}`);
    console.log("Scaffold post-verification passed.");
  }
}

export async function scaffoldCommand(options: ScaffoldOptions): Promise<void> {
  const { targetDir, dryRun, verbose, pm, localLink } = options;
  console.log(`Resolved dependency: cinecode@${resolveCinecodeDep(localLink)}`);
  const blocking = await checkTargetDir(targetDir, options.force);
  if (blocking.length > 0 && options.force && verbose) {
    console.log(`Proceeding with --force. Existing files preserved: ${blocking.join(", ")}`);
  }

  const plan = generateScaffoldPlan(options);
  if (dryRun) {
    console.log("Dry run - would create:\n");
    for (const file of plan.files) console.log(`  write ${relative(process.cwd(), file.path)}`);
    if (plan.gitInit) console.log("  git init");
    if (plan.gitignoreEntries.length > 0) {
      console.log("  .gitignore entries:");
      for (const entry of plan.gitignoreEntries) console.log(`    ${entry}`);
    }
    if (options.installBinaries) console.log("  run cinecode doctor --install-binaries");
    console.log("");
    return;
  }

  await executePlan(plan, options);
  await verifyScaffold(targetDir, options.language, verbose);
  if (options.skipInstall !== true) {
    await installDependencies(targetDir, pm, verbose);
  }
  if (options.installBinaries) {
    await installProjectBinariesPostInstall(targetDir, verbose);
  }
  printNextSteps(targetDir, pm);
}

export function createScaffoldCommand(): Command {
  return new Command("create-cinecode")
    .description("Create a new Cinecode project")
    .version(CREATE_CINECODE_VERSION)
    .argument("<directory>", "Target directory")
    .option("--ts", "Use TypeScript (skips the language prompt)", false)
    .option("--js", "Use JavaScript (skips the language prompt)", false)
    .option("-n, --name <name>", "Project package name (slugified)")
    .option("-t, --template <name>", `Template preset (${availableTemplates().join(", ")})`)
    .option("--fps <number>", "Frames per second", "30")
    .option("--resolution <WxH>", "Resolution geometry, e.g. 1920x1080", "1920x1080")
    .option("--pm <pm>", "Package manager: pnpm, npm, yarn, bun")
    .option("--install-binaries", "Install verified binaries into .cinecode/bin after scaffold", false)
    .option("--no-git", "Skip git initialization")
    .option("--local-link", "Use local workspace dependency for development", false)
    .option("--skip-install", "Skip dependency installation", false)
    .option("-f, --force", "Proceed even if directory is not empty", false)
    .option("--dry-run", "Print plan without writing files", false)
    .option("-v, --verbose", "Verbose output", false)
    .action(async (directory: string, opts: Record<string, unknown>) => {
      const targetDir = resolve(directory);
      if (opts.ts && opts.js) {
        console.error("Conflicting flags: --ts and --js cannot be used together.");
        process.exitCode = 2;
        return;
      }
      const template = opts.template as string | undefined;
      if (template !== undefined) {
        if (!availableTemplates().includes(template)) {
          console.error(`Unknown template "${template}". Available: ${availableTemplates().join(", ")}`);
          process.exitCode = 2;
          return;
        }
        if (template === "javascript" && opts.ts) {
          console.error('Conflicting flags: --ts and template "javascript" cannot be used together.');
          process.exitCode = 2;
          return;
        }
        if (template === "typescript" && opts.js) {
          console.error('Conflicting flags: --js and template "typescript" cannot be used together.');
          process.exitCode = 2;
          return;
        }
      }

      let language: Language | undefined = opts.ts ? "typescript" : opts.js ? "javascript" : undefined;
      if (!language) {
        if (template === "javascript") language = "javascript";
        else if (template === "typescript" || isPresetTemplate(template)) language = "typescript";
        else language = await selectLanguage();
      }

      let projectName: string | undefined;
      try {
        projectName = typeof opts.name === "string" ? slugifyPackageName(opts.name) : undefined;
      } catch (err) {
        console.error((err as Error).message);
        process.exitCode = 2;
        return;
      }

      const fps = parseInt(String(opts.fps ?? "30"), 10);
      if (Number.isNaN(fps) || fps < 1 || fps > 120) {
        console.error("FPS must be a number between 1 and 120");
        process.exitCode = 2;
        return;
      }
      const resolution = String(opts.resolution ?? "1920x1080");
      if (!/^(\d+)x(\d+)$/.test(resolution)) {
        console.error('Resolution must be in format "WIDTHxHEIGHT" (e.g., 1920x1080)');
        process.exitCode = 2;
        return;
      }

      const requestedPm = opts.pm as string | undefined;
      if (requestedPm !== undefined && !(VALID_PMS as readonly string[]).includes(requestedPm)) {
        console.error(`Unknown package manager "${requestedPm}". Expected: pnpm, npm, yarn, bun.`);
        process.exitCode = 2;
        return;
      }
      const pm = (requestedPm as PackageManager | undefined) ?? detectPackageManager();

      await scaffoldCommand({
        targetDir,
        language,
        name: projectName,
        template,
        fps,
        resolution,
        noGit: opts.git === false,
        localLink: Boolean(opts.localLink),
        force: Boolean(opts.force),
        dryRun: Boolean(opts.dryRun),
        verbose: Boolean(opts.verbose),
        skipInstall: Boolean(opts.skipInstall),
        installBinaries: Boolean(opts.installBinaries),
        pm,
      });
    });
}
