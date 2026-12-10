import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createError, ErrorCode } from "../../errors/index.js";
import { runReport } from "../output/run-report.js";
import { processStdout } from "../output/streams.js";

const here = dirname(fileURLToPath(import.meta.url));

function resolveSchemaPath(fileName: string): string {
  let current = here;
  for (let i = 0; i < 6; i += 1) {
    for (const candidate of [resolve(current, fileName), resolve(current, "dist", fileName)]) {
      if (existsSync(candidate)) return candidate;
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return resolve(here, "../../../..", fileName);
}

export async function schemaCommand(kindOrOpts: string | Record<string, unknown> = "config"): Promise<void> {
  const kindInput = typeof kindOrOpts === "string" ? kindOrOpts : "config";
  const kind = kindInput.trim().toLowerCase() || "config";
  let fileName: string;
  if (kind === "config" || kind === "cinecode") fileName = "cinecode.schema.json";
  else if (kind === "air" || kind === "ir") fileName = "cinecode.air.schema.json";
  else {
    throw createError(ErrorCode.CC1014, {
      kind: "schema kind",
      name: kindInput,
      available: "config, air",
    });
  }

  const schemaPath = resolveSchemaPath(fileName);
  const raw = JSON.parse(readFileSync(schemaPath, "utf8")) as Record<string, unknown>;
  runReport.result({ kind: kind === "air" || kind === "ir" ? "air" : "config", schema: raw });
  if (!runReport.isMachine()) {
    processStdout(`${JSON.stringify(raw, null, 2)}\n`);
  }
}
