import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compileMarkdownForDist } from "./frontmatter.mjs";
import { LEGACY_PARITY_DOCS } from "./reconciler.mjs";

const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function walkFiles(dir, rootDir, out = new Map()) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, rootDir, out);
    } else if (entry.isFile() && (entry.name.endsWith(".md") || entry.name.endsWith(".txt"))) {
      out.set(path.relative(rootDir, full).replaceAll("\\", "/"), readFileSync(full, "utf8"));
    }
  }
  return out;
}

function assertNoMonorepoLeaks(relPath, text) {
  const outsideCode = text.replace(/```[\s\S]*?```/g, "");
  if (/\.\.\/\.\.\/docs\//.test(outsideCode)) {
    throw new Error(`dist/docs/${relPath} contains forbidden monorepo relative link '../../docs/'`);
  }
}

/** Compiles canonical docs/ (or pre-reconciled file map) into pure stripped GFM + llms*.txt under packages/cinecode/dist/docs/. */
export function buildDistDocsMap(sourceFiles) {
  const compiled = new Map();
  for (const [relPath, raw] of [...sourceFiles.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (LEGACY_PARITY_DOCS.has(relPath)) continue;
    if (relPath.endsWith(".txt")) {
      compiled.set(relPath, raw);
      continue;
    }
    if (relPath.endsWith(".md")) {
      const stripped = compileMarkdownForDist(raw);
      assertNoMonorepoLeaks(relPath, stripped);
      compiled.set(relPath, stripped);
    }
  }
  return compiled;
}

/** Compiles docs/ directly into packages/cinecode/dist/docs/ on disk. */
export function compileDocsToDist({ repoRoot = defaultRoot, sourceFiles = null } = {}) {
  const docsDir = path.join(repoRoot, "docs");
  const distDocsDir = path.join(repoRoot, "packages", "cinecode", "dist", "docs");
  const inputMap = sourceFiles ?? walkFiles(docsDir, docsDir);
  const compiled = buildDistDocsMap(inputMap);

  rmSync(distDocsDir, { recursive: true, force: true });
  for (const [relPath, content] of compiled.entries()) {
    const dest = path.join(distDocsDir, relPath);
    mkdirSync(path.dirname(dest), { recursive: true });
    writeFileSync(dest, content, "utf8");
  }

  return { fileCount: compiled.size, distDocsDir, compiled };
}
