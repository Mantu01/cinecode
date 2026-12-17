import { Command } from "commander";
import { CINECODE_VERSION } from "../version.js";
import { COMMANDS, formatHelpText } from "./registry/assemble.js";
import { attachCommandHelp } from "./registry/build.js";
import type { CommandSpec } from "./registry/types.js";
import type { Reporter } from "./output/reporter.js";
import { setTableNoColor } from "./output/table.js";

/** Single source for the global options every command exposes. */
export const GLOBAL_OPTIONS: ReadonlyArray<readonly [string, string]> = [
  ["--root <dir>", "Project root directory"],
  ["--config <path>", "Config file path"],
  ["--json", "Emit machine-readable output"],
  ["--no-color", "Disable coloured output"],
  ["-v, --verbose", "Verbose output"],
  ["--quiet", "Suppress progress and success output"],
  ["--log-level <level>", "Log level (silent, error, warn, info, debug)"],
  ["--events [path]", "Stream NDJSON progress events to stderr or file"],
  ["--set <path=value>", "Override a config key (repeatable)"],
  ["--licence", "Show licence information"],
];

function longFlagOf(flags: string): string {
  return flags.split(/[ ,]+/).find((part) => part.startsWith("--"))!;
}

/** Adds the global options, the deprecated alias and the in-process exit guard. */
export function applyGlobalOptions(command: Command): Command {
  for (const [flags, description] of GLOBAL_OPTIONS) {
    const long = longFlagOf(flags);
    if (!command.options.some((option) => option.long === long)) {
      if (long === "--set") {
        command.option(flags, description, (val: string, prev?: string[]) => [...(prev ?? []), val]);
      } else {
        command.option(flags, description);
      }
    }
  }
  command.exitOverride();
  for (const child of command.commands) applyGlobalOptions(child);
  return command;
}

function describeCommand(command: Command, spec: CommandSpec): Command {
  applyGlobalOptions(command);
  attachCommandHelp(command, spec);
  return command;
}

export async function updateInvocationState(patch: {
  verbose?: boolean;
  noColor?: boolean;
  machine?: boolean;
  quiet?: boolean;
  logLevel?: "silent" | "error" | "warn" | "info" | "debug";
}): Promise<void> {
  if (patch.noColor !== undefined) setTableNoColor(patch.noColor);
  const { setInvocationState } = await import("../observability/index.js");
  setInvocationState(patch);
}

export interface RawGlobals {
  readonly json: boolean;
  readonly noColor: boolean;
  readonly verbose: boolean;
  readonly quiet: boolean;
}

export function scanRawGlobals(raw: readonly string[]): RawGlobals {
  const has = (flag: string): boolean => raw.some((arg) => arg === flag || arg === `${flag}=true`);
  const noColorEnv = Boolean(process.env.NO_COLOR) && !process.env.FORCE_COLOR;
  return {
    json: has("--json"),
    noColor: has("--no-color") || noColorEnv,
    verbose: raw.some((arg) => arg === "--verbose" || arg === "-v"),
    quiet: has("--quiet"),
  };
}

export function configureRunOutput(command: Command, reporter: Reporter): { readonly getCapturedErr: () => string } {
  let errBuffer = "";
  const output = {
    writeOut: (text: string) => reporter.writeRawStdout(text),
    writeErr: (text: string) => {
      errBuffer += text;
    },
  };
  const apply = (target: Command): void => {
    target.configureOutput(output);
    for (const child of target.commands) apply(child);
  };
  apply(command);
  return { getCapturedErr: () => errBuffer };
}

/** Informational commands print text only: no envelope, no summary, no error line. */
export const INFORMATIONAL_COMMANDS = new Set(["help", "version"]);

export function registerStubs(program: Command): void {
  const existing = new Set(program.commands.map((command) => command.name()));
  for (const spec of COMMANDS) {
    if (existing.has(spec.name)) continue;
    const command = program.command(spec.name).description(spec.summary).allowUnknownOption().allowExcessArguments();
    if (spec.aliases) {
      for (const alias of spec.aliases) {
        command.alias(alias);
      }
    }
    describeCommand(command, spec);
  }
}

export function describeSpec(command: Command, spec: CommandSpec): Command {
  return describeCommand(command, spec);
}

export function createProgram(showAll = false): Command {
  const program = new Command()
    .name("cinecode")
    .description("Code-first 2D animation engine and video generation framework")
    .version(CINECODE_VERSION, "-V, --version", "Show version number")
    .allowExcessArguments(false)
    .enablePositionalOptions()
    .showSuggestionAfterError(true)
    .exitOverride();

  applyGlobalOptions(program);
  program.addHelpText("after", formatHelpText(showAll));

  return program;
}
