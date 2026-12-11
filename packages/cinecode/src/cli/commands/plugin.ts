import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { readPackageMarker } from "../../plugin/discover.js";
import { isPathInside, resolveRealPathOrAncestor } from "../../media/paths.js";
import { scaffoldPlugin, type TemplateType } from "../../plugin/scaffold/index.js";
import { loadProjectContext } from "../resolve/project-context.js";
import { runReport } from "../output/run-report.js";
import { UsageError } from "../shared/usage-error.js";

const SUPPORTED_API_MAJOR = 1;
const LOCAL_PLUGIN_EXTS = new Set([".js", ".mjs", ".cjs", ".ts", ".mts", ".cts"]);
const INDEX_NAMES = ["index.ts", "index.mts", "index.cts", "index.js", "index.mjs", "index.cjs"] as const;

export interface InstalledPluginInfo {
  readonly name: string;
  readonly version: string;
  readonly source: "dependencies" | "source-plugins" | "local-plugins";
  readonly apiVersion: string;
  readonly compatible: boolean;
  readonly enabled: boolean;
  readonly active: boolean;
  readonly permissions: readonly string[];
  readonly kind?: string;
  readonly description?: string;
  readonly resolvedSource?: string;
  readonly hash?: string;
}

export interface ListPluginsOptions {
  readonly verify?: boolean;
  readonly sourceDir?: string;
  readonly unsafeAllowExternalPaths?: boolean;
}

export interface ProjectPluginsInspection {
  readonly plugins: readonly InstalledPluginInfo[];
  readonly blockedParentLeaks: readonly string[];
}

function hashFileSha256(filePath: string): string | undefined {
  if (!fs.existsSync(filePath)) return undefined;
  return createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function scanLocalPluginDir(
  dirPath: string,
  projectRoot: string,
  sourceTag: "source-plugins" | "local-plugins",
  verify: boolean,
  unsafeAllowExternal: boolean,
  out: InstalledPluginInfo[],
  blockedParentLeaks: string[],
): void {
  if (!fs.existsSync(dirPath)) return;
  const realRoot = resolveRealPathOrAncestor(projectRoot);
  if (!unsafeAllowExternal && !isPathInside(realRoot, resolveRealPathOrAncestor(dirPath))) {
    blockedParentLeaks.push(dirPath);
    return;
  }
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    let targetPath: string | undefined;
    if (entry.isFile() && LOCAL_PLUGIN_EXTS.has(path.extname(entry.name).toLowerCase())) {
      targetPath = path.join(dirPath, entry.name);
    } else if (entry.isDirectory() || entry.isSymbolicLink()) {
      for (const idx of INDEX_NAMES) {
        const candidate = path.join(dirPath, entry.name, idx);
        if (fs.existsSync(candidate)) {
          targetPath = candidate;
          break;
        }
      }
    }
    if (!targetPath) continue;
    if (!unsafeAllowExternal && !isPathInside(realRoot, resolveRealPathOrAncestor(targetPath))) {
      blockedParentLeaks.push(targetPath);
      continue;
    }
    out.push({
      name: entry.name.replace(/\.[^.]+$/, ""),
      version: "local",
      source: sourceTag,
      apiVersion: "1.0.0",
      compatible: true,
      enabled: true,
      active: true,
      permissions: ["frame:process"],
      kind: "effect",
      resolvedSource: targetPath,
      ...(verify ? { hash: hashFileSha256(targetPath) } : {}),
    });
  }
}

export function inspectProjectPlugins(
  projectDir = process.cwd(),
  options: ListPluginsOptions = {},
): ProjectPluginsInspection {
  const projectRoot = path.resolve(projectDir);
  const pkgJsonPath = path.join(projectRoot, "package.json");
  const result: InstalledPluginInfo[] = [];
  const blockedParentLeaks: string[] = [];
  const verify = options.verify === true;
  const unsafeAllowExternal = options.unsafeAllowExternalPaths === true;

  const sourceDir = options.sourceDir
    ? (path.isAbsolute(options.sourceDir) ? path.resolve(options.sourceDir) : path.resolve(projectRoot, options.sourceDir))
    : path.resolve(projectRoot, "src");
  const sourcePluginsDir = path.join(sourceDir, "plugins");
  scanLocalPluginDir(sourcePluginsDir, projectRoot, "source-plugins", verify, unsafeAllowExternal, result, blockedParentLeaks);

  const rootPluginsDir = path.join(projectRoot, "plugins");
  if (path.resolve(rootPluginsDir) !== path.resolve(sourcePluginsDir)) {
    scanLocalPluginDir(rootPluginsDir, projectRoot, "local-plugins", verify, unsafeAllowExternal, result, blockedParentLeaks);
  }

  if (!fs.existsSync(pkgJsonPath)) return { plugins: result, blockedParentLeaks };

  try {
    const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    const localNodeModules = path.join(projectRoot, "node_modules");
    const realLocalNodeModules = resolveRealPathOrAncestor(localNodeModules);
    const req = createRequire(pkgJsonPath);

    for (const [depName, version] of Object.entries(deps)) {
      const directPkgPath = path.join(localNodeModules, depName, "package.json");
      let depPkgPath: string | undefined = fs.existsSync(directPkgPath) ? directPkgPath : undefined;
      if (!depPkgPath) {
        try {
          const hoisted = req.resolve(`${depName}/package.json`);
          if (!unsafeAllowExternal && !isPathInside(realLocalNodeModules, resolveRealPathOrAncestor(hoisted))) {
            if (depName.startsWith("@cinecode/plugin-") || depName.includes("cinecode-plugin")) {
              blockedParentLeaks.push(depName);
            }
            continue;
          }
          depPkgPath = hoisted;
        } catch {
          depPkgPath = undefined;
        }
      }

      let depPkg: Record<string, unknown> | undefined;
      if (depPkgPath) {
        try {
          depPkg = JSON.parse(fs.readFileSync(depPkgPath, "utf8")) as Record<string, unknown>;
        } catch {
          depPkg = undefined;
        }
      }
      const isNamedPlugin = depName.startsWith("@cinecode/plugin-") || depName.includes("cinecode-plugin");
      const marker = depPkg ? readPackageMarker(depPkg) : null;
      if (!isNamedPlugin && !marker) continue;

      let permissions: string[] = ["frame:process"];
      let kind: string = marker?.kinds[0] ?? "effect";
      let description = "";
      let apiVersion = "1.0.0";
      let resolvedVersion = String(version);
      let resolvedSource: string | undefined;
      let hash: string | undefined;
      if (depPkg && depPkgPath) {
        const depDir = path.dirname(depPkgPath);
        if (typeof depPkg.version === "string") resolvedVersion = depPkg.version;
        const cinecodeMeta = depPkg.cinecode as Record<string, unknown> | undefined;
        if (cinecodeMeta) {
          if (Array.isArray(cinecodeMeta.permissions)) permissions = cinecodeMeta.permissions as string[];
          if (typeof cinecodeMeta.kind === "string") kind = cinecodeMeta.kind;
          if (typeof cinecodeMeta.description === "string") description = cinecodeMeta.description;
          if (typeof cinecodeMeta.apiVersion === "string") apiVersion = cinecodeMeta.apiVersion;
        }
        const entryRel = typeof depPkg.main === "string" ? depPkg.main : marker?.entries[0] ?? "package.json";
        resolvedSource = path.resolve(depDir, entryRel);
        if (verify) {
          hash = hashFileSha256(resolvedSource) ?? hashFileSha256(depPkgPath);
        }
      }
      const compatible = Number.parseInt(apiVersion.split(".")[0] ?? "", 10) === SUPPORTED_API_MAJOR;
      result.push({
        name: depName,
        version: resolvedVersion,
        source: "dependencies",
        apiVersion,
        compatible,
        enabled: compatible,
        active: compatible,
        permissions,
        kind,
        description,
        ...(resolvedSource ? { resolvedSource } : {}),
        ...(hash ? { hash } : {}),
      });
    }
  } catch {
    // Note: ignore malformed project package.json during listing
  }
  return { plugins: result, blockedParentLeaks };
}

export function listInstalledPlugins(projectDir = process.cwd(), options: ListPluginsOptions = {}): InstalledPluginInfo[] {
  return [...inspectProjectPlugins(projectDir, options).plugins];
}

interface PluginOptions {
  type?: TemplateType;
  desc?: string;
  author?: string;
  root?: string;
  config?: string;
  force?: boolean;
  verify?: boolean;
}

function detectPackageManager(baseDir: string): "pnpm" | "yarn" | "bun" | "npm" {
  if (fs.existsSync(path.join(baseDir, "pnpm-lock.yaml"))) return "pnpm";
  if (fs.existsSync(path.join(baseDir, "yarn.lock"))) return "yarn";
  if (fs.existsSync(path.join(baseDir, "bun.lockb")) || fs.existsSync(path.join(baseDir, "bun.lock"))) return "bun";
  if (fs.existsSync(path.join(baseDir, "package-lock.json"))) return "npm";
  const ua = (process.env.npm_config_user_agent ?? "").toLowerCase();
  if (ua.startsWith("pnpm")) return "pnpm";
  if (ua.startsWith("yarn")) return "yarn";
  if (ua.startsWith("bun")) return "bun";
  return "npm";
}

function pluginBaseDir(options: PluginOptions, context?: import("../gate/preflight.js").PreflightContext): string {
  return context?.resolution?.root ?? (options.root ? path.resolve(options.root) : process.cwd());
}

export async function pluginCommand(
  action = "list",
  name?: string,
  options: PluginOptions = {},
  context?: import("../gate/preflight.js").PreflightContext,
): Promise<void> {
  if (action !== "list" && action !== "init") {
    throw new UsageError(`Unknown plugin action '${action}'. Use 'list' or 'init'.`);
  }
  if (action === "list") {
    type PluginCfgShape = { sourceDir?: string; project?: { sourceDir?: string; unsafeAllowExternalPaths?: boolean } };
    let cfg = context?.resolution?.config as PluginCfgShape | undefined;
    const baseDir = pluginBaseDir(options, context);
    if (!cfg) {
      try {
        const loaded = await loadProjectContext({ root: baseDir, config: options.config, allowStandalone: true });
        cfg = loaded.config as unknown as PluginCfgShape;
      } catch {
        cfg = undefined;
      }
    }
    const inspection = inspectProjectPlugins(baseDir, {
      verify: options.verify === true,
      sourceDir: cfg?.sourceDir ?? cfg?.project?.sourceDir,
      unsafeAllowExternalPaths: cfg?.project?.unsafeAllowExternalPaths,
    });
    const plugins = inspection.plugins;
    runReport.result({
      action: "list",
      verify: options.verify === true,
      plugins,
      blockedParentLeaks: inspection.blockedParentLeaks,
    });
    if (plugins.length === 0 && inspection.blockedParentLeaks.length === 0) {
      if (!runReport.isMachine()) runReport.diagnostic("No Cinecode plugins installed in project.");
      return;
    }
    if (!runReport.isMachine()) {
      if (plugins.length > 0) {
        const header = options.verify
          ? "NAME".padEnd(35) + "VERSION".padEnd(12) + "STATUS".padEnd(12) + "SHA-256"
          : "NAME".padEnd(35) + "VERSION".padEnd(12) + "SOURCE".padEnd(16) + "STATUS".padEnd(12) + "PERMISSIONS";
        runReport.diagnostic(header);
        runReport.diagnostic("-".repeat(95));
        for (const plugin of plugins) {
          const line = options.verify
            ? plugin.name.padEnd(35) + plugin.version.padEnd(12) + (plugin.compatible ? "active" : "incompatible").padEnd(12) + (plugin.hash ?? "unverified")
            : plugin.name.padEnd(35) + plugin.version.padEnd(12) + plugin.source.padEnd(16) + (plugin.compatible ? "active" : "incompatible").padEnd(12) + plugin.permissions.join(", ");
          runReport.diagnostic(line);
        }
      }
      if (inspection.blockedParentLeaks.length > 0) {
        runReport.diagnostic(`Blocked parent leaks (${inspection.blockedParentLeaks.length}): ${inspection.blockedParentLeaks.join(", ")}`);
      }
    }
    return;
  }

  const pluginName = name || "my-plugin";
  const baseDir = pluginBaseDir(options, context);
  const outputDir = path.join(baseDir, "plugins", pluginName);
  if (fs.existsSync(outputDir) && fs.readdirSync(outputDir).length > 0 && options.force !== true) {
    throw new UsageError(`Plugin directory '${outputDir}' already exists and is not empty. Pass --force to overwrite.`);
  }
  if (!runReport.isMachine()) runReport.diagnostic(`Scaffolding new plugin '${pluginName}' (type: ${options.type ?? "effect"}) in ${outputDir}...`);
  const result = scaffoldPlugin({
    name: pluginName,
    type: options.type ?? "effect",
    description: options.desc,
    author: options.author,
    outputDir,
  });
  for (const file of result.files) {
    runReport.artifact({ kind: "plugin", path: file, units: 1, unit: "file" });
  }
  runReport.result({ action: "init", target: result.targetDir, files: result.files });
  if (!runReport.isMachine()) {
    const pm = detectPackageManager(baseDir);
    runReport.diagnostic(`✔ Created plugin project in: ${result.targetDir}`);
    for (const file of result.files) runReport.diagnostic(`  + ${file}`);
    runReport.diagnostic("\nNext steps:");
    runReport.diagnostic(`  cd ${path.relative(process.cwd(), result.targetDir) || "."}`);
    runReport.diagnostic(`  ${pm} install`);
    runReport.diagnostic(`  ${pm} run dev`);
  }
}
