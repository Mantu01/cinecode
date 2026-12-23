import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import type { PackageManager } from "./detect-pm.js";
import { __dirname } from "./meta.js";
import type { Language } from "./prompt.js";

export const FRAMEWORK_RANGE = "^1.0.0";
export const TEMPLATE_PRESETS = ["starter", "video", "3d", "graphic", "audio", "pdf", "anime"] as const;
export type TemplatePreset = (typeof TEMPLATE_PRESETS)[number];

const TEMPLATES_DIR = existsSync(resolve(__dirname, "templates"))
  ? resolve(__dirname, "templates")
  : resolve(__dirname, "../templates");
const CONFIG_NAMES = [
  "cinecode.config.ts",
  "cinecode.config.js",
  "cinecode.config.mjs",
  "cinecode.config.cjs",
  "cinecode.json",
];
const ENTRY_NAMES = ["main.ts", "main.js", "main.mts", "main.mjs"];

export interface ScaffoldOptions {
  readonly targetDir: string;
  readonly language: Language;
  readonly name?: string;
  readonly template?: string;
  readonly fps: number;
  readonly resolution: string;
  readonly noGit: boolean;
  readonly force: boolean;
  readonly dryRun: boolean;
  readonly verbose: boolean;
  readonly pm: PackageManager;
  readonly skipInstall?: boolean;
  readonly localLink?: boolean;
  readonly installBinaries?: boolean;
}

export interface FilePlan {
  readonly path: string;
  readonly content: string;
}

export interface ScaffoldPlan {
  readonly files: readonly FilePlan[];
  readonly gitignoreEntries: readonly string[];
  readonly gitInit: boolean;
}

export function isPresetTemplate(name: string | undefined): name is TemplatePreset {
  return name !== undefined && (TEMPLATE_PRESETS as readonly string[]).includes(name);
}

export function availableTemplates(): string[] {
  const presets = existsSync(resolve(TEMPLATES_DIR, "presets"))
    ? readdirSync(resolve(TEMPLATES_DIR, "presets"), { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
    : [];
  const langs = readdirSync(TEMPLATES_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory() && e.name !== "canonical" && e.name !== "presets")
    .map((e) => e.name);
  return [...new Set([...presets, ...langs])].sort();
}

/** Same rule as the CLI: lowercase, separators become hyphens, invalid runs removed. */
export function slugifyPackageName(value: string): string {
  const slug = value.trim().toLowerCase().replace(/[\s_]+/g, "-").replace(/[^a-z0-9]+/g, "-").replace(/-{2,}/g, "-").replace(/^-+|-+$/g, "");
  if (!/^[a-z0-9][a-z0-9-]{0,213}$/.test(slug)) {
    throw new Error(`Invalid project name "${value}": expected lowercase letters, digits, and single hyphens.`);
  }
  return slug;
}

export function resolveCinecodeDep(localLink?: boolean): string {
  return localLink ? "workspace:*" : FRAMEWORK_RANGE;
}

function renderTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => vars[key] ?? "");
}

function listTemplateFiles(templateDir: string): string[] {
  const files: string[] = [];
  function walk(dir: string, prefix: string): void {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(resolve(dir, entry.name), rel);
      else files.push(rel);
    }
  }
  walk(templateDir, "");
  return files;
}

export function generateScaffoldPlan(options: ScaffoldOptions): ScaffoldPlan {
  const { targetDir, language, fps, resolution, noGit, localLink, template } = options;
  if (template && !availableTemplates().includes(template)) {
    throw new Error(`Unknown template "${template}". Available: ${availableTemplates().join(", ")}`);
  }

  const isTypeScript = language === "typescript";
  const ext = isTypeScript ? "ts" : "js";
  const [width, height] = resolution.split("x").map(Number);
  const dep = resolveCinecodeDep(localLink);
  const baseLang = template === "javascript" ? "javascript" : template === "typescript" ? "typescript" : language;
  const baseDir = resolve(TEMPLATES_DIR, baseLang);
  if (!existsSync(baseDir)) {
    throw new Error(`Missing base template "${baseLang}" at ${baseDir}`);
  }

  const vars = {
    FPS: String(fps),
    RESOLUTION: resolution,
    WIDTH: String(width),
    HEIGHT: String(height),
    EXT: ext,
    CONFIG_EXT: ext,
    LANGUAGE: language,
    CINECODE_DEP: dep,
    PROJECT_NAME: slugifyPackageName(options.name ?? basename(targetDir)),
    TYPECHECK_SCRIPT: isTypeScript ? "tsc --noEmit" : "node --check main.js && node --check cinecode.config.js && node --check cinecode.theme.js",
  };

  const filesByRel = new Map<string, string>();
  for (const relPath of listTemplateFiles(baseDir)) {
    const content = readFileSync(resolve(baseDir, relPath), "utf-8");
    filesByRel.set(relPath, content.includes("{{") ? renderTemplate(content, vars) : content);
  }

  if (isPresetTemplate(template)) {
    const presetDir = resolve(TEMPLATES_DIR, "presets", template);
    if (!existsSync(presetDir)) {
      throw new Error(`Missing preset template "${template}" at ${presetDir}`);
    }
    const entryName = `main.${ext}`;
    const presetEntryPath = resolve(presetDir, entryName);
    const fallbackEntryPath = resolve(presetDir, "main.ts");
    const rawEntry = readFileSync(existsSync(presetEntryPath) ? presetEntryPath : fallbackEntryPath, "utf-8");
    filesByRel.set(entryName, rawEntry.includes("{{") ? renderTemplate(rawEntry, vars) : rawEntry);
  }

  const files: FilePlan[] = [];
  for (const [relPath, content] of filesByRel) {
    files.push({ path: resolve(targetDir, relPath), content });
  }
  if (!filesByRel.has("src/.gitkeep")) {
    files.push({ path: resolve(targetDir, "src/.gitkeep"), content: "" });
  }
  if (!filesByRel.has("media/.gitkeep")) {
    files.push({ path: resolve(targetDir, "media/.gitkeep"), content: "" });
  }
  if (!filesByRel.has("output/.gitkeep")) {
    files.push({ path: resolve(targetDir, "output/.gitkeep"), content: "" });
  }

  return {
    files,
    gitignoreEntries: ["output", ".cinecode/cache"],
    gitInit: !noGit && !existsSync(resolve(targetDir, ".git")),
  };
}

export function findAncestorConfig(startDir: string): string | null {
  let current = resolve(startDir);
  while (true) {
    for (const name of CONFIG_NAMES) {
      const candidate = resolve(current, name);
      if (existsSync(candidate)) return candidate;
    }
    const entry = ENTRY_NAMES.map((name) => resolve(current, name)).find((p) => existsSync(p));
    if (entry && existsSync(resolve(current, ".cinecode"))) return entry;
    if (entry && existsSync(resolve(current, "package.json"))) {
      try {
        const pkg = JSON.parse(readFileSync(resolve(current, "package.json"), "utf-8")) as { dependencies?: Record<string, unknown>; devDependencies?: Record<string, unknown> };
        if (pkg.dependencies?.cinecode || pkg.devDependencies?.cinecode) return entry;
      // Note: handled: unreadable ancestor package.json does not block scaffold
      } catch {
        void 0;
      }
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
}

export function getBlockingFiles(targetDir: string): string[] {
  const blocking: string[] = [];
  if (!existsSync(targetDir)) return blocking;
  try {
    for (const entry of readdirSync(targetDir, { withFileTypes: true })) {
      if (entry.name !== ".git") blocking.push(entry.name);
    }
  } catch {
    void 0;
  }
  return blocking;
}

export async function checkTargetDir(targetDir: string, force: boolean): Promise<string[]> {
  const ancestorConfig = findAncestorConfig(targetDir);
  if (ancestorConfig) {
    throw new Error(
      `[CC1003] Cannot scaffold inside an existing Cinecode project: found config at ${ancestorConfig}. Scaffold in an isolated directory.`,
    );
  }
  const blocking = getBlockingFiles(targetDir);
  if (blocking.length > 0 && !force) {
    throw new Error(
      `[CC1003] Target directory is not empty. Blocking files: ${blocking.join(", ")}. Use --force to proceed.`,
    );
  }
  return blocking;
}
