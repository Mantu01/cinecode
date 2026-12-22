import type { CommandSpec, SerializableCommandSpec } from "./types.js";
import { PRODUCT_RENDER_COMMANDS } from "./commands-product-render.js";
import { PRODUCT_AUTHOR_COMMANDS } from "./commands-product-author.js";
import { RESOURCE_COMMANDS } from "./commands-resource.js";
import { MAINTENANCE_COMMANDS } from "./commands-maintenance.js";
import { declareResultKeys } from "../output/reporter-helpers.js";
import { renderTable, sectionHeader } from "../output/table.js";

export const INFORMATIONAL_COMMANDS: readonly CommandSpec[] = [];

export const COMMANDS: readonly CommandSpec[] = [
  ...PRODUCT_RENDER_COMMANDS,
  ...PRODUCT_AUTHOR_COMMANDS,
  ...RESOURCE_COMMANDS,
  ...MAINTENANCE_COMMANDS,
  ...INFORMATIONAL_COMMANDS,
];

for (const cmd of COMMANDS) {
  declareResultKeys(cmd.name, cmd.machineResult?.properties);
}

export function findCommand(name: string): CommandSpec | undefined {
  return COMMANDS.find((command) => command.name === name || command.aliases?.includes(name));
}

export function commandNames(): string[] {
  return COMMANDS.map((command) => command.name);
}

function distance(a: string, b: string): number {
  let previous = Array.from({ length: a.length + 1 }, (_, index) => index);
  for (let row = 1; row <= b.length; row += 1) {
    const current = [row];
    for (let column = 1; column <= a.length; column += 1) {
      const cost = a[column - 1] === b[row - 1] ? 0 : 1;
      current[column] = Math.min(current[column - 1]! + 1, previous[column]! + 1, previous[column - 1]! + cost);
    }
    previous = current;
  }
  return previous[a.length]!;
}

/** Closest documented command name or alias, or undefined when nothing is close enough. */
export function suggestCommand(name: string): string | undefined {
  let best: string | undefined;
  let bestDistance = 4;
  for (const command of COMMANDS) {
    const candidates = [command.name, ...(command.aliases ?? [])];
    for (const candidate of candidates) {
      const next = distance(name, candidate);
      if (next < bestDistance) {
        best = command.name;
        bestDistance = next;
      }
    }
  }
  return best;
}

export function serializeRegistry(): SerializableCommandSpec[] {
  return JSON.parse(JSON.stringify(COMMANDS.map((cmd) => {
    const rest = { ...cmd } as Record<string, unknown>;
    delete rest.loadAction;
    delete rest.needsModuleHook;
    delete rest.needsCanvas;
    return rest;
  }))) as SerializableCommandSpec[];
}

const WORKFLOW_GROUPS: ReadonlyArray<{ readonly title: string; readonly names: readonly string[] }> = [
  { title: "Authoring & Scaffold", names: ["init", "theme", "plugin", "media"] },
  { title: "Live Preview & Inspection", names: ["dev", "preview", "validate", "inspect", "compare", "test"] },
  { title: "Rendering & Export", names: ["render", "still", "export"] },
  { title: "Diagnostics & Cleanup", names: ["doctor", "clean", "upgrade", "schema", "explain", "completion", "license"] },
];

export function formatHelpText(showAll = false): string {
  const byName = new Map(COMMANDS.map((cmd) => [cmd.name, cmd]));
  const formatGroup = (title: string, names: readonly string[]): string | null => {
    const cmds = names
      .map((name) => byName.get(name))
      .filter((cmd): cmd is CommandSpec => Boolean(cmd && (showAll || !cmd.hidden)));
    if (cmds.length === 0) return null;
    const rows = cmds.map((cmd) => [cmd.name.padEnd(16), cmd.summary]);
    return `${sectionHeader(`${title}:`)}\n${renderTable(rows, { indent: 2 })}`;
  };

  const sections = WORKFLOW_GROUPS.map((g) => formatGroup(g.title, g.names)).filter((s): s is string => s !== null);

  if (showAll) {
    const aliasRows: string[][] = [];
    for (const cmd of COMMANDS) {
      if (cmd.aliases && cmd.aliases.length > 0) {
        for (const alias of cmd.aliases) {
          aliasRows.push([alias.padEnd(16), `-> ${cmd.name}`]);
        }
      }
    }
    if (aliasRows.length > 0) {
      sections.push(`${sectionHeader("Forwarding Aliases:")}\n${renderTable(aliasRows, { indent: 2 })}`);
    }
  } else {
    sections.push("(Run `cinecode help --all` to show maintenance commands & aliases)");
  }

  sections.push(
    "Project discovery:\n  --root <dir> or --config <path> wins. Otherwise the nearest cinecode config is used,\n  searching upward stops at package.json or .git, and parent projects are never searched.",
  );

  return `\n${sections.join("\n\n")}`;
}

