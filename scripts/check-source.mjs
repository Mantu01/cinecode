import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(repoRoot, "package.json"));
const ts = require("typescript");

export const MAX_FILE_LINES = 399;

export const ALLOWED_ENUM_FILES = new Set(["packages/cinecode/src/errors/code-enum.ts"]);

export const LEGACY_OVER_400_LIMITS = {};

const SOURCE_ROOTS = ["packages/cinecode/src", "packages/create-cinecode/src"];

function walkTsFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkTsFiles(full, out);
    else if (entry.isFile() && entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

export function countLogicalLines(text) {
  if (text.length === 0) return 0;
  return text.replace(/\r?\n$/, "").split(/\r?\n/).length;
}

function hasDeclareModifier(node) {
  if (!ts.canHaveModifiers(node)) return false;
  const mods = ts.getModifiers(node);
  return Boolean(mods?.some((mod) => mod.kind === ts.SyntaxKind.DeclareKeyword));
}

export function analyzeSourceText(relPath, text) {
  const normalized = relPath.replaceAll("\\", "/");
  const issues = [];
  const lineCount = countLogicalLines(text);
  const legacyMax = LEGACY_OVER_400_LIMITS[normalized];

  if (lineCount > MAX_FILE_LINES) {
    if (legacyMax === undefined) {
      issues.push(`${normalized}: ${lineCount} lines exceeds ${MAX_FILE_LINES}-line limit`);
    } else if (lineCount > legacyMax) {
      issues.push(`${normalized}: legacy file grew to ${lineCount} lines (cap ${legacyMax})`);
    }
  }

  const sf = ts.createSourceFile(normalized, text, ts.ScriptTarget.Latest, true);
  const visit = (node) => {
    if (ts.isEnumDeclaration(node) && !ALLOWED_ENUM_FILES.has(normalized)) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      issues.push(`${normalized}:${line}: non-erasable enum "${node.name.text}" is forbidden`);
    }
    if (ts.isModuleDeclaration(node) && !ts.isStringLiteral(node.name)) {
      if (!normalized.endsWith(".d.ts") || !hasDeclareModifier(node)) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        issues.push(`${normalized}:${line}: non-erasable namespace "${node.name.getText(sf)}" is forbidden`);
      }
    }
    if (ts.isDecorator(node)) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      issues.push(`${normalized}:${line}: non-erasable decorator is forbidden`);
    }
    if (ts.isCallExpression(node)) {
      const expr = node.expression;
      const isDotRandom =
        ts.isPropertyAccessExpression(expr) &&
        ts.isIdentifier(expr.expression) &&
        expr.expression.text === "Math" &&
        expr.name.text === "random";
      const isBracketRandom =
        ts.isElementAccessExpression(expr) &&
        ts.isIdentifier(expr.expression) &&
        expr.expression.text === "Math" &&
        ts.isStringLiteralLike(expr.argumentExpression) &&
        expr.argumentExpression.text === "random";
      if (isDotRandom || isBracketRandom) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        issues.push(`${normalized}:${line}: Math.random() is forbidden in src/; use seeded random(seed)`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);

  return { lineCount, issues, isLegacyOver400: lineCount > MAX_FILE_LINES && legacyMax !== undefined };
}

export function runSourceChecks(rootDir = repoRoot, explicitFiles = null) {
  const files = explicitFiles
    ? explicitFiles.map((f) => path.resolve(rootDir, f))
    : SOURCE_ROOTS.flatMap((rel) => walkTsFiles(path.join(rootDir, rel))).sort();

  const issues = [];
  const legacyActive = [];
  const shrinkable = [];
  const seenNormalized = new Set();

  for (const file of files) {
    const rel = path.relative(rootDir, file).replaceAll("\\", "/");
    seenNormalized.add(rel);
    const text = readFileSync(file, "utf8");
    const result = analyzeSourceText(rel, text);
    issues.push(...result.issues);
    if (result.isLegacyOver400) legacyActive.push(`${rel} (${result.lineCount})`);
    if (LEGACY_OVER_400_LIMITS[rel] !== undefined && result.lineCount <= MAX_FILE_LINES) {
      shrinkable.push(rel);
    }
  }

  if (!explicitFiles) {
    for (const rel of Object.keys(LEGACY_OVER_400_LIMITS)) {
      if (!seenNormalized.has(rel)) shrinkable.push(`${rel} (removed)`);
    }
  }

  return { checked: files.length, issues, legacyActive, shrinkable };
}

const invokedDirectly = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (invokedDirectly) {
  const args = process.argv.slice(2);
  const fileFlags = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--file" && args[i + 1]) {
      fileFlags.push(args[i + 1]);
      i += 1;
    }
  }

  const report = runSourceChecks(repoRoot, fileFlags.length > 0 ? fileFlags : null);
  if (report.issues.length > 0) {
    console.error(`check-source failed (${report.issues.length} issue(s)):\n${report.issues.map((i) => `  - ${i}`).join("\n")}`);
    process.exit(1);
  }
  if (report.shrinkable.length > 0) {
    console.log(`note: legacy allowlist entries ready to remove: ${report.shrinkable.join(", ")}`);
  }
  console.log(
    `check-source ok: ${report.checked} TS files checked, 0 violations (${report.legacyActive.length} legacy >400 files capped)`,
  );
}
