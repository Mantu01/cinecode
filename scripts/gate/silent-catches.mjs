import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function collectTsFiles(target, out = []) {
  const st = statSync(target);
  if (st.isFile()) {
    if ((target.endsWith(".ts") || target.endsWith(".tsx")) && !target.endsWith(".d.ts")) out.push(target);
    return out;
  }
  if (!st.isDirectory()) return out;
  for (const entry of readdirSync(target, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === "dist-test") continue;
    collectTsFiles(path.join(target, entry.name), out);
  }
  return out;
}

function checkFile(filePath) {
  const sourceText = readFileSync(filePath, "utf8");
  const sf = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true);
  const violations = [];

  function visit(node) {
    if (ts.isCatchClause(node)) {
      const { block } = node;
      if (block.statements.length === 0) {
        const inner = sourceText.slice(block.getStart(sf) + 1, block.getEnd() - 1).trim();
        if (!inner.includes("//") && !inner.includes("/*")) {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          violations.push({ file: filePath, line: line + 1 });
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sf);
  return violations;
}

const args = process.argv.slice(2);
const targets = args.length > 0 ? args.map((a) => path.resolve(a)) : [path.join(repoRoot, "packages", "cinecode", "src")];
const files = [];
for (const t of targets) collectTsFiles(t, files);

const allViolations = [];
for (const file of files) {
  allViolations.push(...checkFile(file));
}

if (allViolations.length > 0) {
  for (const v of allViolations) {
    console.error(`${v.file}:${v.line} error: catch block discarded without a code or handling comment`);
  }
  process.exit(1);
}

console.log(`silent-catches ok: ${files.length} files checked, 0 violations`);
