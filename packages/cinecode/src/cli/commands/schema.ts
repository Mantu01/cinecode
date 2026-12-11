import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { generateSchemaJson } from "../../config/json-schema.js";
import { createError, ErrorCode } from "../../errors/index.js";
import { generateAirSchemaJson } from "../../ir/schema.js";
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
  let canonicalKind: "config" | "air";
  if (kind === "config" || kind === "cinecode") {
    fileName = "cinecode.schema.json";
    canonicalKind = "config";
  } else if (kind === "air" || kind === "ir") {
    fileName = "cinecode.air.schema.json";
    canonicalKind = "air";
  } else {
    throw createError(ErrorCode.CC1014, {
      kind: "schema kind",
      name: kindInput,
      available: "config, air",
    });
  }

  const schemaPath = resolveSchemaPath(fileName);
  const rawText = existsSync(schemaPath)
    ? readFileSync(schemaPath, "utf8")
    : canonicalKind === "air"
      ? generateAirSchemaJson()
      : generateSchemaJson();
  const raw = JSON.parse(rawText) as Record<string, unknown>;
  runReport.result({ kind: canonicalKind, schema: raw });
  if (!runReport.isMachine()) {
    processStdout(`${JSON.stringify(raw, null, 2)}\n`);
  }
}
