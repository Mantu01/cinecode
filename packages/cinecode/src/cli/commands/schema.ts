import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createError, ErrorCode } from "../../errors/index.js";
import { runReport } from "../output/run-report.js";
import { processStdout } from "../output/streams.js";

const here = dirname(fileURLToPath(import.meta.url));

function resolveSchemaPath(fileName: string): string {
  let current = here;
  for (let i = 0; i < 6; i++) {
    const candidate = resolve(current, fileName);
    if (existsSync(candidate)) return candidate;
    const parent = resolve(current, "..");
    if (parent === current) break;
    current = parent;
  }
  return resolve(here, "../../../..", fileName);
}

export async function schemaCommand(kindInput = "config"): Promise<void> {
  const kind = kindInput.trim().toLowerCase();
  let fileName: string;
  if (kind === "config" || kind === "cinecode") fileName = "cinecode.schema.json";
  else if (kind === "air" || kind === "ir") fileName = "cinecode.air.schema.json";
  else {
    throw createError(ErrorCode.CC1014, {
      option: "kind",
      value: kindInput,
      expected: "config or air",
    });
  }

  const raw = JSON.parse(readFileSync(resolveSchemaPath(fileName), "utf8")) as Record<string, unknown>;
  runReport.result({ kind: kind === "air" || kind === "ir" ? "air" : "config", schema: raw });
  if (!runReport.isMachine()) {
    processStdout(`${JSON.stringify(raw, null, 2)}\n`);
  }
}
