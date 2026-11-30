import { createError, ErrorCode } from "../../errors/codes.js";

const BASE_KEYS = ["explain", "dryRun", "command", "targets", "roots"] as const;
const declared = new Map<string, ReadonlySet<string>>();

export function declareResultKeys(command: string, properties?: Readonly<Record<string, unknown>>): void {
  if (!properties) return;
  declared.set(command, new Set([...Object.keys(properties), ...BASE_KEYS]));
}

export function assertDeclaredResultKeys(command: string, result: Record<string, unknown>): void {
  const allowed = declared.get(command);
  if (!allowed) return;
  for (const key of Object.keys(result)) {
    if (!allowed.has(key)) {
      throw createError(ErrorCode.CC9002, {
        reason: `Result key '${key}' is not declared in machineResult schema for command '${command}'`,
      });
    }
  }
}
