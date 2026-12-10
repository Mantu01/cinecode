import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { scanConfigConsumers } from "./consumer-scanner.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

function defaultValueFor(fieldPath, defaults) {
  let cur = defaults;
  for (const part of fieldPath.replace(/\[\]/g, "").split(".")) {
    if (cur === undefined || cur === null || typeof cur !== "object") return undefined;
    cur = cur[part];
  }
  return cur;
}

function configSectionGroup(fieldPath) {
  const root = fieldPath.split(".")[0].replace(/\[\]$/, "");
  if (["$schema", "extends", "schemaVersion", "project", "agentRules", "gitignore", "overwrite", "concurrency"].includes(root)) {
    return "project";
  }
  if (["video", "images", "fonts", "dev"].includes(root)) {
    return "video-dev";
  }
  if (root === "render") {
    const sub = fieldPath.split(".")[1] ?? "";
    if (["fps", "resolution", "format", "quality", "codec", "crf", "preset", "hardwareAcceleration", "platformPreset", "bitrate", "alpha", "twoPass"].includes(sub)) {
      return "render-encoding";
    }
    return "render-pipeline";
  }
  return "audio-plugins-media";
}

/** Extracts config JSON schema, AIR schema, output plans, platform presets, and AST consumers. */
export async function extractSchemasContract(rootDir = repoRoot) {
  const pkgDir = path.join(rootDir, "packages", "cinecode");
  const emitDir = path.join(pkgDir, "dist", "esm");

  const configSchema = JSON.parse(readFileSync(path.join(pkgDir, "cinecode.schema.json"), "utf8"));
  const airSchema = JSON.parse(readFileSync(path.join(pkgDir, "cinecode.air.schema.json"), "utf8"));

  const { collectSchemaFields, generateReferenceMarkdown, generateManifestReferenceMarkdown } = await import(
    pathToFileURL(path.join(emitDir, "config", "json-schema.js")).href
  );
  const { DEFAULTS } = await import(pathToFileURL(path.join(emitDir, "config", "defaults.js")).href);
  const { REMOVED_CONFIG_KEYS } = await import(pathToFileURL(path.join(emitDir, "config", "validator.js")).href);
  const { OUTPUT_FORMATS, OUTPUT_PLANS } = await import(pathToFileURL(path.join(emitDir, "core", "output-plan.js")).href);
  const { PLATFORM_PRESETS } = await import(pathToFileURL(path.join(emitDir, "config", "zod-schema.js")).href);
  const { PLATFORM_PRESET_MAP } = await import(pathToFileURL(path.join(emitDir, "encoder", "platform-presets.js")).href);
  const { formatCapabilityReport } = await import(pathToFileURL(path.join(emitDir, "media", "formats.js")).href);

  const rawFields = collectSchemaFields();
  const { inventory, orphans } = scanConfigConsumers(rawFields, rootDir);
  if (orphans.length > 0) {
    throw new Error(`Orphan config schema key(s) with no AST consumer: ${orphans.join(", ")}`);
  }

  const consumerMap = new Map(inventory.map((item) => [item.path, item]));
  const configFields = rawFields.map((field) => {
    const info = consumerMap.get(field.path);
    return {
      path: field.path,
      group: configSectionGroup(field.path),
      type: field.type,
      values: [...field.values],
      default: defaultValueFor(field.path, DEFAULTS),
      required: field.required,
      consumers: info?.consumers ?? [],
      effect: info?.effect ?? "",
    };
  });

  const airTopProps = Object.entries(airSchema.properties ?? {}).map(([name, def]) => ({
    name,
    type: Array.isArray(def?.type) ? def.type.join(" | ") : (def?.type ?? (def?.anyOf ? "union" : "any")),
    required: Array.isArray(airSchema.required) && airSchema.required.includes(name),
    default: def?.default,
  }));

  const trackClips = airSchema.properties?.tracks?.items?.properties?.clips?.items?.anyOf ?? [];
  const leafUnion = trackClips[0]?.oneOf ?? trackClips[0]?.anyOf ?? [];
  const airClipTypes = leafUnion
    .map((branch) => {
      const typeName = branch?.properties?.type?.const;
      if (!typeName) return null;
      const required = new Set(branch.required ?? []);
      const props = Object.keys(branch.properties ?? {}).filter((k) => k !== "type");
      return { type: typeName, required: [...required], properties: props };
    })
    .filter(Boolean)
    .sort((a, b) => a.type.localeCompare(b.type));

  const containerNode = trackClips[1];
  const containerTypes = containerNode?.properties?.type?.enum ?? [];

  const outputPlans = OUTPUT_FORMATS.map((fmt) => OUTPUT_PLANS[fmt]);
  const presets = PLATFORM_PRESETS.map((id) => PLATFORM_PRESET_MAP[id]).filter(Boolean);

  return {
    configSchema,
    airSchema,
    configFields,
    removedConfigKeys: { ...REMOVED_CONFIG_KEYS },
    legacyConfigReferenceMarkdown: generateReferenceMarkdown(),
    legacyManifestReferenceMarkdown: generateManifestReferenceMarkdown(),
    airTopProps,
    airClipTypes,
    airContainerTypes: [...containerTypes],
    outputFormats: [...OUTPUT_FORMATS],
    outputPlans,
    capabilityReport: formatCapabilityReport(),
    platformPresets: presets,
  };
}
