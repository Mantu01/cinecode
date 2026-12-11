#!/usr/bin/env node
import "../renderer/canvas-init.js";
import { guardRuntime } from "./shared/runtime-guard.js";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runCli } from "./program.js";
import { RUNTIME_EXIT_CODE } from "./shared/exit-codes.js";
import { ensureUnifiedModuleHook } from "../loader/ts-hook.js";

export { createProgram, runCli, type RunCliOptions } from "./program.js";
export { MACHINE_SCHEMA_VERSION, runReport, validateMachineReport, type MachineReport } from "./output/run-report.js";
export { EXIT_CODES, EXIT_CODE_MEANINGS, exitCodeForError, ExitSignal } from "./shared/exit-codes.js";

function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    const a = realpathSync(entry);
    const b = realpathSync(fileURLToPath(import.meta.url));
    return process.platform === "win32" || process.platform === "darwin"
      ? a.toLowerCase() === b.toLowerCase()
      : a === b;
  // Note: handled: probe treats unreadable input as unsupported
  } catch {
    return false;
  }
}

function isFastInformationalArgv(argv: readonly string[]): boolean {
  const args = argv.slice(2);
  if (args.length === 0) return true;
  const first = args[0];
  if (first === "help" || first === "version" || first === "licence" || first === "license") return true;
  return args.some((arg) => arg === "--help" || arg === "-h" || arg === "--version" || arg === "-V" || arg === "--licence");
}

if (isEntryPoint()) {
  try {
    guardRuntime();
  } catch (error) {
    if (error && error instanceof Error && error.name === "UnsupportedRuntimeError") {
      process.stderr.write(`${error.message}\n`);
      process.exit(RUNTIME_EXIT_CODE);
    }
    throw error;
  }
  if (!isFastInformationalArgv(process.argv)) {
    ensureUnifiedModuleHook();
  }
  const code = await runCli(process.argv);
  process.exit(code);
}

