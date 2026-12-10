import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildDistDocsMap } from "./docs/compiler.mjs";
import {
  checkCodeSnippets,
  checkContractCoverage,
  checkFormatCleanliness,
  checkLinksAndAnchors,
  checkTokenCeilings,
  checkZeroDrift,
  walkAll,
} from "./docs/gates.mjs";
import { reconcileDocsCorpus } from "./docs/reconciler.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const docsDir = path.join(repoRoot, "docs");
const distDocsDir = path.join(repoRoot, "packages", "cinecode", "dist", "docs");

const { files: expectedDocs, contracts } = await reconcileDocsCorpus(repoRoot);
const expectedDist = buildDistDocsMap(expectedDocs);
const actualDocs = walkAll(docsDir);
const actualDist = walkAll(distDocsDir);

const gate1 = checkZeroDrift(expectedDocs, expectedDist, actualDocs, actualDist);
const gate2 = checkContractCoverage(contracts, actualDocs, actualDist);
const gate3 = checkLinksAndAnchors(repoRoot, actualDocs, actualDist);
const gate4 = checkTokenCeilings(repoRoot, actualDocs, actualDist);
const gate5 = checkCodeSnippets(repoRoot, actualDocs);
const gate6 = checkFormatCleanliness(actualDist);

const allIssues = [
  ...gate1.map((x) => `[Gate 1: Zero-Drift] ${x}`),
  ...gate2.map((x) => `[Gate 2: Coverage] ${x}`),
  ...gate3.map((x) => `[Gate 3: Links/Anchors] ${x}`),
  ...gate4.map((x) => `[Gate 4: Token Ceiling] ${x}`),
  ...gate5.issues.map((x) => `[Gate 5: Snippets] ${x}`),
  ...gate6.map((x) => `[Gate 6: Format] ${x}`),
];

if (allIssues.length > 0) {
  console.error(`check-docs failed (${allIssues.length} issue(s)):\n${allIssues.slice(0, 40).map((i) => `  - ${i}`).join("\n")}`);
  process.exit(1);
}

console.log(
  `check-docs ok: 6 gates passed (${actualDocs.size} docs, ${actualDist.size} dist/docs, ${contracts.exportsContract.totalSymbols} API symbols, ${contracts.cliContract.commandCount} CLI commands, ${contracts.schemaContract.configFields.length} config keys, ${contracts.errorsContract.count} error codes, ${gate5.checked} TS snippets)`,
);
