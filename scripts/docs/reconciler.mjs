import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { extractCliContract } from "./extractors/cli-extractor.mjs";
import { extractErrorsContract } from "./extractors/errors-extractor.mjs";
import { extractPackageExports } from "./extractors/exports-extractor.mjs";
import { extractSchemasContract } from "./extractors/schema-extractor.mjs";
import {
  applyDeprecationBanner,
  formatFrontmatter,
  parseFrontmatter,
  reconcileGeneratedMarkers,
} from "./frontmatter.mjs";
import { renderApiPages, renderCliPages } from "./renderers.mjs";
import {
  renderArchitectureDataPages,
  renderConfigPages,
  renderErrorMessagePages,
  renderLlmsCatalog,
  renderSchemaPages,
} from "./renderers-reference.mjs";

const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export const LEGACY_PARITY_DOCS = new Set([
  "config-reference.md",
  "config-inventory.md",
  "command-reference.md",
]);

function walkMarkdown(dir, rootDir, out = new Map()) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkMarkdown(full, rootDir, out);
    } else if (entry.isFile() && entry.name.endsWith(".md")) {
      const rel = path.relative(rootDir, full).replaceAll("\\", "/");
      out.set(rel, readFileSync(full, "utf8"));
    }
  }
  return out;
}

function isHandAuthoredRel(relPath) {
  if (relPath === "index.md" || relPath === "reference/index.md") return true;
  if (relPath.startsWith("getting-started/") || relPath.startsWith("guides/")) return true;
  if (
    relPath.startsWith("architecture/") &&
    relPath !== "architecture/output-formats.md" &&
    relPath !== "architecture/platform-presets.md"
  ) {
    return true;
  }
  return false;
}

function renderLegacyConfigInventory(schemaContract) {
  const fieldRows = schemaContract.configFields.map((field) => {
    const consumers = field.consumers.map((c) => `\`${c}\``).join(", ");
    return `| \`${field.path}\` | ${consumers} | ${field.effect.replace(/\|/g, "\\|")} |`;
  });
  const removedRows = Object.entries(schemaContract.removedConfigKeys)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([key, note]) => `| \`${key}\` | ${String(note).replace(/\|/g, "\\|")} |`);

  return [
    "# Configuration Consumer Inventory",
    "",
    "Generated from `collectSchemaFields()` and TypeScript AST consumer scan (`scripts/docs/extractors/consumer-scanner.mjs`).",
    "",
    "| Key | Consumer(s) | Effect |",
    "| --- | --- | --- |",
    ...fieldRows,
    "",
    "## Removed keys",
    "",
    "| Key | Replacement / Reason |",
    "| --- | --- |",
    ...removedRows,
    "",
  ].join("\n");
}

function renderLegacyCommandReference(cliContract) {
  const rows = cliContract.commands.map(
    (cmd) => `| [\`cinecode ${cmd.name}\`](./reference/cli/${cmd.name}.md) | ${cmd.category} | ${cmd.summary.replace(/\|/g, "\\|")} |`,
  );
  return [
    "# CLI Command Reference Index",
    "",
    "See per-command leaves under [reference/cli/index.md](./reference/cli/index.md). Use `cinecode render --list` to print supported formats and presets.",
    "",
    "| Command | Category | Summary |",
    "| --- | --- | --- |",
    ...rows,
    "",
  ].join("\n");
}

/** Reconciles all generated and hand-authored docs into a deterministic Map<relPath, content>. */
export async function reconcileDocsCorpus(rootDir = defaultRoot) {
  const docsDir = path.join(rootDir, "docs");
  const existingMap = walkMarkdown(docsDir, docsDir);

  const exportsContract = extractPackageExports(rootDir);
  const cliContract = await extractCliContract(rootDir);
  const schemaContract = await extractSchemasContract(rootDir);
  const errorsContract = await extractErrorsContract(rootDir);

  const output = new Map();

  // Preserve and reconcile hand-authored Evergreen corpus pages.
  for (const [relPath, raw] of [...existingMap.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (!isHandAuthoredRel(relPath)) continue;
    const { data, body } = parseFrontmatter(raw);
    if (!data) {
      output.set(relPath, raw);
      continue;
    }
    let nextBody = reconcileGeneratedMarkers(body.trimStart(), {
      version: `Framework v${exportsContract.version} · Node \`>=22.18.0\` · Machine Schema v${cliContract.versions.machineSchema}`,
    });
    nextBody = applyDeprecationBanner(nextBody, data, relPath).trimEnd();
    output.set(relPath, `${formatFrontmatter(data)}\n\n${nextBody}\n`);
  }

  for (const [k, v] of renderApiPages(exportsContract, existingMap)) output.set(k, v);
  for (const [k, v] of renderCliPages(cliContract, existingMap)) output.set(k, v);
  for (const [k, v] of renderConfigPages(schemaContract, existingMap)) output.set(k, v);
  for (const [k, v] of renderSchemaPages(schemaContract, existingMap)) output.set(k, v);
  for (const [k, v] of renderArchitectureDataPages(schemaContract, existingMap)) output.set(k, v);
  for (const [k, v] of renderErrorMessagePages(errorsContract, existingMap)) output.set(k, v);

  // Build llms.txt (+ auto-sharded llms-<domain>.txt) strictly from Evergreen pages.
  for (const [k, v] of renderLlmsCatalog(output, exportsContract.version)) {
    output.set(k, v);
  }

  // Legacy root parity docs required by existing config/preset tests (excluded from dist/docs/).
  output.set("config-reference.md", schemaContract.legacyConfigReferenceMarkdown);
  output.set("config-inventory.md", renderLegacyConfigInventory(schemaContract));
  output.set("command-reference.md", renderLegacyCommandReference(cliContract));

  return {
    files: output,
    contracts: { exportsContract, cliContract, schemaContract, errorsContract },
  };
}
