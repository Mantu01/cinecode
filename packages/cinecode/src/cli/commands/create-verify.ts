import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { containsPath } from "../../config/roots.js";
import { validateConfig } from "../../config/validator.js";
import { createProjectResolver } from "../resolve/project-resolver.js";

export interface ScaffoldVerificationReport {
  readonly configValid: boolean;
  readonly manifestValid: boolean;
  readonly entryInsideProject: boolean;
  readonly sourceDirExists: boolean;
  readonly mediaDirExists: boolean;
  readonly gitignoreExists: boolean;
  readonly gitWarning: boolean;
  readonly verificationErrors: readonly string[];
}

export async function verifyScaffold(
  projectDir: string,
  haveFiles: boolean,
  noGit: boolean,
): Promise<ScaffoldVerificationReport> {
  if (!haveFiles) {
    return {
      configValid: false,
      manifestValid: false,
      entryInsideProject: false,
      sourceDirExists: false,
      mediaDirExists: false,
      gitignoreExists: false,
      gitWarning: true,
      verificationErrors: [],
    };
  }

  let configValid = false;
  let manifestValid = false;
  let entryInsideProject = false;
  let sourceDirExists = false;
  let mediaDirExists = false;
  let gitignoreExists = false;
  let gitWarning = false;
  const verificationErrors: string[] = [];

  const ext = existsSync(join(projectDir, "cinecode.config.js")) ? "js" : "ts";
  const configPath = join(projectDir, `cinecode.config.${ext}`);
  const manifestPath = join(projectDir, `main.${ext}`);
  let dependenciesInstalled = false;
  try {
    createRequire(join(projectDir, "package.json")).resolve("cinecode/package.json");
    dependenciesInstalled = true;
  } catch {
    verificationErrors.push(
      "cinecode is not installed in the project; config and manifest were checked structurally only. Run the install step to validate them fully.",
    );
  }

  try {
    if (!dependenciesInstalled) {
      configValid = !existsSync(configPath) || readFileSync(configPath, "utf-8").includes("defineConfig");
      manifestValid = existsSync(manifestPath) && readFileSync(manifestPath, "utf-8").includes("compose");
      entryInsideProject = existsSync(configPath)
        ? /entry:\s*"\.\//.test(readFileSync(configPath, "utf-8"))
        : existsSync(manifestPath);
      sourceDirExists = existsSync(join(projectDir, "src"));
      mediaDirExists = existsSync(join(projectDir, "media"));
      gitignoreExists = existsSync(join(projectDir, ".gitignore"));
      gitWarning = !noGit && !existsSync(join(projectDir, ".git"));
      return {
        configValid,
        manifestValid,
        entryInsideProject,
        sourceDirExists,
        mediaDirExists,
        gitignoreExists,
        gitWarning,
        verificationErrors,
      };
    }

    const resolution = await createProjectResolver({ root: projectDir, requireSelection: false }).resolve();
    const validation = validateConfig(resolution.config, resolution.configPath, resolution.root);
    configValid = validation.errors.length === 0;
    verificationErrors.push(...validation.errors.map((issue) => `${resolution.configPath}: ${issue.message}`));
    manifestValid = resolution.compositions.length > 0 || (resolution.manifest?.validation?.valid ?? false);
    for (const issue of resolution.manifest?.validation?.errors ?? []) {
      verificationErrors.push(`${resolution.manifestPath}: ${issue.message}`);
    }
    const entry = resolution.config.project?.entry ?? "./main.ts";
    entryInsideProject = containsPath(resolution.root, resolve(resolution.root, entry));
    sourceDirExists = existsSync(resolution.context.roots.source);
    mediaDirExists = existsSync(resolution.context.roots.media);
    gitignoreExists = existsSync(join(projectDir, ".gitignore"));
    gitWarning = !noGit && !existsSync(join(projectDir, ".git"));
  } catch (error) {
    verificationErrors.push(error instanceof Error ? error.message : String(error));
  }

  return {
    configValid,
    manifestValid,
    entryInsideProject,
    sourceDirExists,
    mediaDirExists,
    gitignoreExists,
    gitWarning,
    verificationErrors,
  };
}
