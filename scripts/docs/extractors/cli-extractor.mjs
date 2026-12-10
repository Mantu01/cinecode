import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

const SUBCOMMANDS_BY_COMMAND = {
  media: [
    { name: "list", usage: "cinecode media list", summary: "List discovered and referenced media files" },
    { name: "search", usage: "cinecode media search <query>", summary: "Search project media entries by substring" },
    { name: "download", usage: "cinecode media download [--confirm]", summary: "Download configured cloudMedia assets" },
    { name: "inspect", usage: "cinecode media inspect <file>", summary: "Inspect container, codec, and duration metadata" },
  ],
  plugin: [
    { name: "list", usage: "cinecode plugin list [--verify]", summary: "List installed project plugins and SHA-256 status" },
    { name: "init", usage: "cinecode plugin init [name] [--type <type>]", summary: "Scaffold a local project plugin under plugins/" },
  ],
};

function longFlagOf(flags) {
  return flags.split(/[,\s]+/).find((part) => part.startsWith("--")) ?? flags;
}

/** Extracts normalized CLI commands, global flags, subcommands, exit codes, and result shapes. */
export async function extractCliContract(rootDir = repoRoot) {
  const emitDir = path.join(rootDir, "packages", "cinecode", "dist", "esm");
  const { serializeRegistry } = await import(pathToFileURL(path.join(emitDir, "cli", "registry", "assemble.js")).href);
  const { GLOBAL_OPTIONS } = await import(pathToFileURL(path.join(emitDir, "cli", "program.js")).href);
  const { EXIT_CODES, EXIT_CODE_MEANINGS, EXIT_CODE_RULES } = await import(
    pathToFileURL(path.join(emitDir, "cli", "shared", "exit-codes.js")).href
  );
  const { MACHINE_SCHEMA_VERSION, FRAMEWORK_VERSION, MANIFEST_SCHEMA_VERSION, PLUGIN_API_VERSION } = await import(
    pathToFileURL(path.join(emitDir, "contracts.js")).href
  );
  const { EXPORT_TARGETS } = await import(pathToFileURL(path.join(emitDir, "cli", "registry", "render-options.js")).href);

  const registry = serializeRegistry();
  const globalOptions = GLOBAL_OPTIONS.map(([flags, description]) => ({
    flags,
    long: longFlagOf(flags),
    description,
    group: "Global",
  }));

  const commands = registry
    .map((cmd) => ({
      name: cmd.name,
      aliases: cmd.aliases ?? [],
      aliasDeprecations: cmd.aliasDeprecations ?? {},
      summary: cmd.summary,
      usage: cmd.usage ?? "",
      category: cmd.category,
      kind: cmd.kind,
      outcome: cmd.outcome,
      network: Boolean(cmd.network),
      destructive: Boolean(cmd.destructive),
      hidden: Boolean(cmd.hidden),
      requiredProject: Boolean(cmd.requiredProject),
      projectSelectorRule: cmd.projectSelectorRule ?? "none",
      contract: cmd.contract ?? { reads: [], writes: [] },
      examples: cmd.examples ?? [],
      options: (cmd.options ?? []).map((opt) => ({
        name: opt.name,
        flags: opt.flags,
        description: opt.description,
        type: opt.type,
        group: opt.group ?? "Target",
        default: opt.default,
        choices: opt.choices ?? null,
        bounds: opt.bounds ?? null,
        conflicts: opt.conflicts ?? [],
        requires: opt.requires ?? [],
        hidden: Boolean(opt.hidden),
      })),
      subcommands: SUBCOMMANDS_BY_COMMAND[cmd.name] ?? [],
      machineResultKeys: Object.keys(cmd.machineResult?.properties ?? {}),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const exitCodes = Object.entries(EXIT_CODES).map(([name, code]) => ({
    name,
    code,
    meaning: EXIT_CODE_MEANINGS[name] ?? "",
  }));

  return {
    versions: {
      framework: FRAMEWORK_VERSION,
      machineSchema: MACHINE_SCHEMA_VERSION,
      manifestSchema: MANIFEST_SCHEMA_VERSION,
      pluginApi: PLUGIN_API_VERSION,
    },
    exportTargets: [...EXPORT_TARGETS],
    globalOptions,
    exitCodes,
    exitCodeRules: [...EXIT_CODE_RULES],
    commandCount: commands.length,
    commands,
  };
}
