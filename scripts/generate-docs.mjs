import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildDistDocsMap, compileDocsToDist } from "./docs/compiler.mjs";
import { reconcileDocsCorpus } from "./docs/reconciler.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const docsDir = path.join(repoRoot, "docs");
const distDocsDir = path.join(repoRoot, "packages", "cinecode", "dist", "docs");
const isCheck = process.argv.includes("--check");

function walkDir(dir, baseDir, out = new Map()) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkDir(full, baseDir, out);
    else if (entry.isFile()) out.set(path.relative(baseDir, full).replaceAll("\\", "/"), readFileSync(full, "utf8"));
  }
  return out;
}

function diffMaps(label, expectedMap, actualMap) {
  const diffs = [];
  for (const [k, exp] of expectedMap.entries()) {
    if (!actualMap.has(k)) diffs.push(`${label}: missing ${k}`);
    else if (actualMap.get(k) !== exp) diffs.push(`${label}: drifted ${k}`);
  }
  for (const k of actualMap.keys()) {
    if (!expectedMap.has(k)) diffs.push(`${label}: unexpected extra ${k}`);
  }
  return diffs;
}

function pruneExtraneous(dir, expectedKeys, baseDir = dir) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      pruneExtraneous(full, expectedKeys, baseDir);
      if (readdirSync(full).length === 0) rmSync(full, { recursive: true, force: true });
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, full).replaceAll("\\", "/");
      if (!expectedKeys.has(rel)) rmSync(full, { force: true });
    }
  }
}

const { files: expectedDocs } = await reconcileDocsCorpus(repoRoot);
const expectedDist = buildDistDocsMap(expectedDocs);

if (isCheck) {
  const actualDocs = walkDir(docsDir, docsDir);
  const actualDist = walkDir(distDocsDir, distDocsDir);
  const problems = [
    ...diffMaps("docs", expectedDocs, actualDocs),
    ...diffMaps("dist/docs", expectedDist, actualDist),
  ];
  if (problems.length > 0) {
    console.error(`generate-docs --check failed (${problems.length} difference(s)):\n${problems.slice(0, 30).join("\n")}`);
    process.exit(1);
  }
  console.log(`generate-docs --check ok: ${expectedDocs.size} docs/ files and ${expectedDist.size} dist/docs/ files matched cleanly.`);
} else {
  const expectedKeys = new Set(expectedDocs.keys());
  pruneExtraneous(docsDir, expectedKeys);
  for (const [relPath, content] of expectedDocs.entries()) {
    const full = path.join(docsDir, relPath);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content, "utf8");
  }
  const compiled = compileDocsToDist({ repoRoot, sourceFiles: expectedDocs });
  console.log(`generate-docs ok: wrote ${expectedDocs.size} docs/ files and compiled ${compiled.fileCount} dist/docs/ files.`);
}
