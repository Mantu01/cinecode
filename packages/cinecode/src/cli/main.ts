#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runCli } from "./program.js";
import { RUNTIME_EXIT_CODE } from "../errors/exit-codes.js";

export { createProgram, runCli, type RunCliOptions } from "./program.js";
export { MACHINE_SCHEMA_VERSION, runReport, validateMachineReport, type MachineReport } from "./output/run-report.js";
export { EXIT_CODES, EXIT_CODE_MEANINGS, exitCodeForError, ExitSignal } from "../errors/exit-codes.js";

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

if (isEntryPoint()) {
  const { assertSupportedRuntime, runtimeVersion } = await import("../loader/runtime.js");
  try {
    assertSupportedRuntime(runtimeVersion());
  } catch (error) {
    if (error && error instanceof Error && error.name === "UnsupportedRuntimeError") {
      process.stderr.write(`${error.message}\n`);
      process.exit(RUNTIME_EXIT_CODE);
    }
    throw error;
  }
  const code = await runCli(process.argv);
  process.exit(code);
}
