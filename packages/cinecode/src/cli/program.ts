import { CommanderError } from "commander";
import { CINECODE_VERSION } from "../version.js";
import { findCommand, formatHelpText, suggestCommand, commandNames } from "./registry/assemble.js";
import { buildCommanderCommand } from "./registry/build.js";
import { EXIT_CODES } from "./shared/exit-codes.js";
import { UsageError } from "./shared/usage-error.js";
import { loadEnabledAliases, resolveAliases } from "./parse/profiles.js";
import { reportError } from "./output/failure-report.js";
import { runReport } from "./output/run-report.js";
import { Reporter } from "./output/reporter.js";
import { processStderr, processStdout, stderrIsTTY } from "./output/streams.js";
import {
  INFORMATIONAL_COMMANDS,
  configureRunOutput,
  createProgram,
  describeSpec,
  registerStubs,
  scanRawGlobals,
  updateInvocationState,
} from "./bootstrap.js";
import { preParseArgs, validateLogLevel, type CliLogLevel } from "./parse/option-parser.js";

export { GLOBAL_OPTIONS, applyGlobalOptions, createProgram } from "./bootstrap.js";

const PASSTHROUGH_TOKENS = new Set(["help", "version"]);

export interface RunCliOptions {
  readonly cwd?: string;
  /** Injected stream writers used by the reporter and commander help/version; default to the process streams. */
  readonly stdout?: (text: string) => void;
  readonly stderr?: (text: string) => void;
  readonly stderrIsTTY?: boolean;
}

/**
 * Constructs a fresh program and runs one argument list. Parsing, home-state
 * reads, colour and verbose decisions all happen here, never at import.
 */
export async function runCli(argv: readonly string[] = process.argv, options: RunCliOptions = {}): Promise<number> {
  const cwd = options.cwd ?? process.cwd();
  const raw = argv.slice(2);
  const rawGlobals = scanRawGlobals(raw);
  const isStderrTTY = options.stderrIsTTY ?? stderrIsTTY();
  const forceColor = Boolean(process.env.FORCE_COLOR);
  const reporter = new Reporter({
    machine: rawGlobals.json,
    quiet: rawGlobals.quiet,
    verbose: rawGlobals.verbose,
    noColor: rawGlobals.noColor,
    stdoutWrite: options.stdout ?? processStdout,
    stderrWrite: options.stderr ?? processStderr,
    stderrIsTTY: isStderrTTY,
  });
  runReport.setReporter(reporter);

  let preParsed: ReturnType<typeof preParseArgs>;
  try {
    preParsed = preParseArgs(raw, (name) => findCommand(name) !== undefined || PASSTHROUGH_TOKENS.has(name));
  } catch (err) {
    return reportError(err, rawGlobals.verbose, !rawGlobals.noColor && (isStderrTTY || forceColor), rawGlobals.json, reporter);
  }

  const showAll = preParsed.globalOptions.all;
  const program = createProgram(showAll);
  const noColor = (preParsed.globalOptions.noColor || Boolean(process.env.NO_COLOR)) && !forceColor;
  if (preParsed.globalOptions.licence) {
    if (preParsed.globalOptions.json) {
      reporter.relabel("license");
      reporter.result({
        license: "MIT",
        spdx: "MIT",
        version: CINECODE_VERSION,
        summary: "Cinecode is MIT licensed.",
      });
      reporter.writeDocument(reporter.finish(EXIT_CODES.success));
      return EXIT_CODES.success;
    }
    reporter.writeRawStdout("Cinecode is MIT licensed.\n");
    return EXIT_CODES.success;
  }
  const machine = preParsed.globalOptions.json;
  const quiet = preParsed.globalOptions.quiet;
  const initialLogLevel: CliLogLevel = preParsed.globalOptions.logLevel ?? (preParsed.globalOptions.verbose ? "debug" : "info");
  const isInformationalInvocation =
    preParsed.globalOptions.help ||
    preParsed.globalOptions.version ||
    (!preParsed.commandToken && raw.length === 0) ||
    (preParsed.commandToken !== undefined && INFORMATIONAL_COMMANDS.has(preParsed.commandToken));

  if (!preParsed.commandToken && !preParsed.globalOptions.help && !preParsed.globalOptions.version) {
    if (machine) {
      reporter.start("cinecode", true);
      reporter.result({ version: CINECODE_VERSION, commands: commandNames() });
      reporter.writeDocument(reporter.finish(EXIT_CODES.success));
      return EXIT_CODES.success;
    }
    const useColor = !noColor && (isStderrTTY || forceColor);
    const title = `Cinecode v${CINECODE_VERSION} — Code-first 2D animation engine and video generation framework`;
    reporter.writeRawStdout(`${useColor ? `\x1b[36m${title}\x1b[0m` : title}\n\n${program.helpInformation()}${formatHelpText(showAll)}\n`);
    return EXIT_CODES.success;
  }

  if (!isInformationalInvocation) {
    await updateInvocationState({
      verbose: preParsed.globalOptions.verbose,
      noColor,
      machine,
      quiet,
      logLevel: initialLogLevel,
    });
  }

  reporter.setMachine(machine);
  reporter.setQuiet(quiet);
  reporter.setLogLevel(initialLogLevel);
  if (preParsed.globalOptions.events !== undefined) {
    reporter.setEvents(preParsed.globalOptions.events, cwd);
  }
  let jsonMode = false;
  let applied: readonly string[] = [];
  let token = preParsed.commandToken;
  let commandArgs = [...preParsed.commandArgs];

  try {
    if (token && !PASSTHROUGH_TOKENS.has(token) && !findCommand(token)) {
      const aliasRoot = preParsed.globalOptions.root ? preParsed.globalOptions.root : cwd;
      const resolution = resolveAliases(
        [token, ...commandArgs],
        loadEnabledAliases(aliasRoot),
        (name) => findCommand(name) !== undefined || PASSTHROUGH_TOKENS.has(name),
        0,
      );
      applied = resolution.applied;
      token = resolution.args[0];
      commandArgs = resolution.args.slice(1);
      if (applied.length > 0 && (!token || (!findCommand(token) && !PASSTHROUGH_TOKENS.has(token)))) {
        const suggestion = token ? suggestCommand(token) : undefined;
        throw new UsageError(
          `Alias ${applied.join(", ")} does not resolve to a known command${suggestion ? `; did you mean ${suggestion}?` : "."}`,
        );
      }
    }

    if (token) {
      const spec = findCommand(token);
      if (spec) {
        if (spec.aliasDeprecations && token in spec.aliasDeprecations) {
          const warning = spec.aliasDeprecations[token]!;
          if (!machine) {
            reporter.warn("CC1014", warning);
          }
        }
        if (token === "media:list") {
          token = "media";
          commandArgs = ["list", ...commandArgs];
        } else if (token === "media:download") {
          token = "media";
          commandArgs = ["download", ...commandArgs];
        } else if (token === "render-multi") {
          token = "render";
        } else if (token === "health") {
          token = "doctor";
        } else if (token === "create") {
          token = "init";
        } else if (token === "check") {
          token = "validate";
        } else if (token === "licence") {
          token = "license";
        }
      }
    }

    reporter.relabel(token ?? "cinecode");
    const spec = token ? findCommand(token) : undefined;
    if (!isInformationalInvocation) {
      reporter.start(spec?.name ?? token ?? "cinecode", machine);
    }
    if (token && spec && preParsed.globalOptions.all && !preParsed.globalOptions.help && !spec.options.some((opt) => opt.name === "all")) {
      throw new UsageError(`error: unknown option '--all' for command '${spec.name}'`);
    }
    if (!isInformationalInvocation && spec) {
      if (spec.needsModuleHook) {
        const { ensureUnifiedModuleHook } = await import("../loader/ts-hook.js");
        ensureUnifiedModuleHook();
      }
      if (spec.needsCanvas) {
        const { initCanvasBackend } = await import("../renderer/canvas-init.js");
        initCanvasBackend();
      }
    }

    if (spec) {
      reporter.describe(spec);
      program.addCommand(describeSpec(buildCommanderCommand(spec, commandNames(), false), spec));
    } else if (token === "help") {
      const target = commandArgs[0] ? findCommand(commandArgs[0]) : undefined;
      if (target) program.addCommand(describeSpec(buildCommanderCommand(target, commandNames(), false), target));
      else registerStubs(program);
    } else {
      registerStubs(program);
    }

    configureRunOutput(program, reporter);

    program.hook("preAction", async (_thisCommand, actionCommand) => {
      const opts = actionCommand.optsWithGlobals();
      if (opts.verbose === true) await updateInvocationState({ verbose: true });
      if (opts.quiet === true) {
        reporter.setQuiet(true);
        await updateInvocationState({ quiet: true });
      }
      if (typeof opts.logLevel === "string") {
        const lvl = validateLogLevel(opts.logLevel);
        reporter.setLogLevel(lvl);
        await updateInvocationState({ logLevel: lvl });
        const { logger } = await import("../observability/logger.js");
        logger.setLevel(lvl);
      } else if (initialLogLevel !== "info") {
        const { logger } = await import("../observability/logger.js");
        logger.setLevel(initialLogLevel);
      }
      if (opts.events !== undefined) {
        reporter.setEvents(opts.events as string | boolean, cwd);
      }
      if (applied.length > 0 && (opts.verbose === true || preParsed.globalOptions.verbose)) reporter.diagnostic(`cinecode: alias ${applied.join(", ")}`);
      if (opts.json === true || preParsed.globalOptions.json) {
        await updateInvocationState({ machine: true });
        const { setJsonMode } = await import("../observability/logger.js");
        setJsonMode(true);
        jsonMode = true;
        reporter.setMachine(true);
      }
    });

    const executionTokens = ["node", "cinecode"];
    if (token) executionTokens.push(token);
    if (preParsed.globalOptions.root) executionTokens.push(`--root=${preParsed.globalOptions.root}`);
    if (preParsed.globalOptions.config) executionTokens.push(`--config=${preParsed.globalOptions.config}`);
    if (preParsed.globalOptions.json) executionTokens.push("--json");
    if (preParsed.globalOptions.noColor) executionTokens.push("--no-color");
    if (preParsed.globalOptions.verbose) executionTokens.push("--verbose");
    if (preParsed.globalOptions.quiet) executionTokens.push("--quiet");
    if (preParsed.globalOptions.all) executionTokens.push("--all");
    if (preParsed.globalOptions.help) executionTokens.push("--help");
    if (preParsed.globalOptions.version) executionTokens.push("--version");
    if (preParsed.globalOptions.logLevel) executionTokens.push(`--log-level=${preParsed.globalOptions.logLevel}`);
    if (typeof preParsed.globalOptions.events === "string") executionTokens.push(`--events=${preParsed.globalOptions.events}`);
    for (const s of preParsed.globalOptions.set) executionTokens.push(`--set=${s}`);
    executionTokens.push(...commandArgs);

    await program.parseAsync(executionTokens);

    const informational = token !== undefined && INFORMATIONAL_COMMANDS.has(token);
    if (!informational) {
      const report = reporter.finish(EXIT_CODES.success);
      reporter.writeDocument(report);
    }
    return EXIT_CODES.success;
  } catch (error) {
    const verbose = program.opts().verbose === true || preParsed.globalOptions.verbose;
    // Help and version are clean exits at the reporting boundary, not failures.
    if (error instanceof CommanderError && error.exitCode === 0) {
      if (!machine && !quiet) {
        for (const warning of reporter.finish(EXIT_CODES.success).warnings) {
          reporter.diagnostic(`\u26A0 [${warning.code}] ${warning.message}`);
        }
      }
      return EXIT_CODES.success;
    }
    return reportError(error, verbose, !noColor && (isStderrTTY || forceColor), machine, reporter);
  } finally {
    if (jsonMode) {
      const { setJsonMode } = await import("../observability/logger.js");
      setJsonMode(false);
    }
    if (!isInformationalInvocation) {
      const { teardownPluginRegistry } = await import("../plugin/registry.js");
      await teardownPluginRegistry().catch(() => undefined);
      const { resetInvocationState } = await import("../observability/invocation-context.js");
      resetInvocationState();
    }
  }
}
