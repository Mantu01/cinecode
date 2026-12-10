import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { estimateTokens, parseFrontmatter, validateFrontmatter } from "./frontmatter.mjs";
import { LEGACY_PARITY_DOCS } from "./reconciler.mjs";

export function walkAll(dir, baseDir = dir, out = new Map()) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkAll(full, baseDir, out);
    else if (entry.isFile()) out.set(path.relative(baseDir, full).replaceAll("\\", "/"), readFileSync(full, "utf8"));
  }
  return out;
}

export function checkZeroDrift(expectedDocs, expectedDist, actualDocs, actualDist) {
  const issues = [];
  for (const [label, expMap, actMap] of [
    ["docs", expectedDocs, actualDocs],
    ["dist/docs", expectedDist, actualDist],
  ]) {
    for (const [k, exp] of expMap.entries()) {
      if (!actMap.has(k)) issues.push(`${label}: missing ${k}`);
      else if (actMap.get(k) !== exp) issues.push(`${label}: drifted ${k}`);
    }
    for (const k of actMap.keys()) {
      if (!expMap.has(k)) issues.push(`${label}: unexpected extra ${k}`);
    }
  }
  return issues;
}

export function checkContractCoverage(contracts, docsMap, distMap) {
  const issues = [];
  const { exportsContract, cliContract, schemaContract, errorsContract } = contracts;

  for (const [label, map] of [
    ["docs", docsMap],
    ["dist/docs", distMap],
  ]) {
    const apiCorpus = [...map.entries()]
      .filter(([k]) => k.startsWith("reference/api/") && k.endsWith(".md"))
      .map(([, v]) => v)
      .join("\n");
    for (const exp of exportsContract.exports) {
      if (!apiCorpus.includes(exp.importSpecifier)) {
        issues.push(`${label}: missing API export subpath '${exp.importSpecifier}'`);
      }
      for (const sym of exp.symbols) {
        if (!apiCorpus.includes(`\`${sym.name}\``)) {
          issues.push(`${label}: missing API symbol '${exp.subpath}#${sym.name}'`);
        }
      }
    }

    const cliCorpus = [...map.entries()]
      .filter(([k]) => k.startsWith("reference/cli/") && k.endsWith(".md"))
      .map(([, v]) => v)
      .join("\n");
    for (const cmd of cliContract.commands) {
      if (!map.has(`reference/cli/${cmd.name}.md`)) {
        issues.push(`${label}: missing CLI command doc reference/cli/${cmd.name}.md`);
      }
      for (const opt of cmd.options) {
        const escapedFlags = opt.flags.replace(/\|/g, "\\|");
        if (!cliCorpus.includes(opt.flags) && !cliCorpus.includes(escapedFlags)) {
          issues.push(`${label}: missing CLI option '${cmd.name} ${opt.flags}'`);
        }
      }
    }
    for (const globalOpt of cliContract.globalOptions) {
      const escapedFlags = globalOpt.flags.replace(/\|/g, "\\|");
      if (!cliCorpus.includes(globalOpt.flags) && !cliCorpus.includes(escapedFlags)) {
        issues.push(`${label}: missing global CLI option '${globalOpt.flags}'`);
      }
    }
    for (const exit of cliContract.exitCodes) {
      if (!cliCorpus.includes(`\`${exit.code}\``)) {
        issues.push(`${label}: missing CLI exit code ${exit.code}`);
      }
    }

    const configCorpus = [...map.entries()]
      .filter(([k]) => k.startsWith("reference/config/") && k.endsWith(".md"))
      .map(([, v]) => v)
      .join("\n");
    for (const field of schemaContract.configFields) {
      if (!configCorpus.includes(`\`${field.path}\``)) {
        issues.push(`${label}: missing config schema field '${field.path}'`);
      }
      if (field.consumers.length === 0) {
        issues.push(`${label}: orphan config schema field '${field.path}' has no AST consumer`);
      }
    }

    const archCorpus = [...map.entries()]
      .filter(([k]) => (k.startsWith("architecture/") || k.startsWith("reference/schemas/")) && k.endsWith(".md"))
      .map(([, v]) => v)
      .join("\n");
    for (const fmt of schemaContract.outputFormats) {
      if (!archCorpus.includes(`\`${fmt}\``)) issues.push(`${label}: missing output format '${fmt}'`);
    }
    for (const preset of schemaContract.platformPresets) {
      if (!archCorpus.includes(`\`${preset.id}\``)) issues.push(`${label}: missing platform preset '${preset.id}'`);
    }
    for (const clip of schemaContract.airClipTypes) {
      if (!archCorpus.includes(`\`${clip.type}\``)) issues.push(`${label}: missing AIR clip type '${clip.type}'`);
    }

    const llmsMessages = [map.get("llms.txt") ?? "", map.get("llms-messages.txt") ?? ""].join("\n");
    for (const err of errorsContract.errors) {
      if (!map.has(err.docPath)) issues.push(`${label}: missing error micro-page '${err.docPath}'`);
      if (!llmsMessages.includes(err.docPath)) issues.push(`${label}: error micro-page '${err.docPath}' missing from llms*.txt`);
    }

    for (const [rel, content] of map.entries()) {
      if (!rel.endsWith(".md") || LEGACY_PARITY_DOCS.has(rel)) continue;
      const { data } = parseFrontmatter(content);
      issues.push(...validateFrontmatter(data, `${label}/${rel}`));
    }
  }

  return issues;
}

function headingAnchors(markdown) {
  const anchors = new Set();
  const stripped = markdown.replace(/```[\s\S]*?```/g, "");
  for (const line of stripped.split(/\r?\n/)) {
    const m = line.match(/^#{1,6}\s+(.+)$/);
    if (!m) continue;
    const slug = m[1]
      .toLowerCase()
      .replace(/`([^`]+)`/g, "$1")
      .replace(/[^a-z0-9\s-]/g, "")
      .trim()
      .replace(/\s+/g, "-");
    if (slug) anchors.add(slug);
  }
  return anchors;
}

function stripCodeForLinkScan(text) {
  return text.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]+`/g, "");
}

export function checkLinksAndAnchors(repoRoot, docsMap, distMap) {
  const issues = [];
  const anchorCache = new Map();

  const validateTarget = (label, baseRel, rawTarget, targetMap, baseRootDir) => {
    if (!rawTarget || /^(https?:|mailto:|data:)/.test(rawTarget)) return;
    if (rawTarget.startsWith("#")) {
      const selfDoc = targetMap.get(baseRel) ?? "";
      const anchors = headingAnchors(selfDoc);
      if (!anchors.has(rawTarget.slice(1))) {
        issues.push(`${label}/${baseRel}: broken self anchor '${rawTarget}'`);
      }
      return;
    }

    if ((label === "dist/docs" || label === "pkg-readme") && /\.\.\/\.\.\/docs\//.test(rawTarget)) {
      issues.push(`${label}/${baseRel}: forbidden monorepo link leak '${rawTarget}'`);
      return;
    }

    const [relPart, anchor] = rawTarget.split("#");
    const resolvedPosix = path.posix.normalize(
      path.posix.dirname(baseRel) === "." ? relPart : path.posix.join(path.posix.dirname(baseRel), relPart),
    );
    const resolvedFs = path.resolve(baseRootDir, path.dirname(baseRel), relPart);

    const targetText = targetMap ? targetMap.get(resolvedPosix) : existsSync(resolvedFs) ? readFileSync(resolvedFs, "utf8") : undefined;
    if (targetText === undefined && !existsSync(resolvedFs)) {
      issues.push(`${label}/${baseRel}: broken link '${rawTarget}' (resolved '${resolvedPosix}')`);
      return;
    }

    if (anchor) {
      const cacheKey = `${label}:${resolvedPosix}`;
      let anchors = anchorCache.get(cacheKey);
      if (!anchors) {
        const text = targetText ?? readFileSync(resolvedFs, "utf8");
        anchors = headingAnchors(text);
        anchorCache.set(cacheKey, anchors);
      }
      if (!anchors.has(anchor)) {
        issues.push(`${label}/${baseRel}: broken anchor '#${anchor}' in '${rawTarget}'`);
      }
    }
  };

  for (const [label, map, dir] of [
    ["docs", docsMap, path.join(repoRoot, "docs")],
    ["dist/docs", distMap, path.join(repoRoot, "packages", "cinecode", "dist", "docs")],
  ]) {
    for (const [rel, raw] of map.entries()) {
      const scanText = stripCodeForLinkScan(raw);
      for (const m of scanText.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
        if (m[0].startsWith("!")) continue;
        validateTarget(label, rel, m[1], map, dir);
      }
      const { data } = rel.endsWith(".md") ? parseFrontmatter(raw) : { data: null };
      for (const relatedPath of data?.related ?? []) {
        if (!map.has(relatedPath)) {
          issues.push(`${label}/${rel}: frontmatter related path missing '${relatedPath}'`);
        }
      }
    }
  }

  for (const [readmeRel, label] of [
    ["README.md", "root-readme"],
    ["packages/cinecode/README.md", "pkg-readme"],
    ["packages/create-cinecode/README.md", "pkg-readme"],
  ]) {
    const abs = path.join(repoRoot, readmeRel);
    if (!existsSync(abs)) continue;
    const scanText = stripCodeForLinkScan(readFileSync(abs, "utf8"));
    for (const m of scanText.matchAll(/\[[^\]]+\]\(([^)\s]+)\)/g)) {
      validateTarget(label, readmeRel, m[1], null, repoRoot);
    }
  }

  return issues;
}

export function checkTokenCeilings(repoRoot, docsMap, distMap) {
  const issues = [];

  // Tier 0: AGENTS.md managed bootloader <= 120 tokens
  const templateAgents = path.join(repoRoot, "packages", "create-cinecode", "templates", "canonical", "AGENTS.md");
  if (!existsSync(templateAgents)) {
    issues.push("Tier 0: missing packages/create-cinecode/templates/canonical/AGENTS.md");
  } else {
    const agentsText = readFileSync(templateAgents, "utf8");
    const tokens = estimateTokens(agentsText);
    if (tokens > 120) issues.push(`Tier 0: canonical AGENTS.md is ${tokens} tokens (max 120)`);
  }

  for (const [label, map] of [
    ["docs", docsMap],
    ["dist/docs", distMap],
  ]) {
    for (const [rel, raw] of map.entries()) {
      if (label === "docs" && (rel === "config-reference.md" || rel === "config-inventory.md")) continue;
      const tokens = estimateTokens(raw);
      if (rel === "index.md") {
        if (tokens > 600) issues.push(`${label}/${rel}: Tier 1A index is ${tokens} tokens (max 600)`);
        continue;
      }
      if (/^llms(-[a-z0-9-]+)?\.txt$/.test(rel)) {
        if (tokens > 3500) issues.push(`${label}/${rel}: Tier 1B catalog is ${tokens} tokens (max 3500)`);
        continue;
      }
      if (rel.startsWith("messages/") && rel !== "messages/index.md") {
        if (tokens < 120 || tokens > 250) {
          issues.push(`${label}/${rel}: Tier 3B message page is ${tokens} tokens (required 120..250)`);
        }
        continue;
      }
      const { data } = parseFrontmatter(raw);
      if (rel.endsWith("/index.md") || data?.kind === "index" || rel === "command-reference.md") {
        if (tokens > 800) issues.push(`${label}/${rel}: Tier 2 index is ${tokens} tokens (max 800)`);
        continue;
      }
      if (rel.startsWith("reference/")) {
        if (tokens > 1500) issues.push(`${label}/${rel}: Tier 3A reference leaf is ${tokens} tokens (max 1500)`);
        continue;
      }
      if (tokens > 1000) {
        issues.push(`${label}/${rel}: Tier 4 guide/architecture leaf is ${tokens} tokens (max 1000)`);
      }
    }
  }

  return issues;
}

export function checkCodeSnippets(repoRoot, docsMap) {
  const issues = [];
  const snippets = [];

  for (const [rel, raw] of docsMap.entries()) {
    if (!rel.endsWith(".md") || LEGACY_PARITY_DOCS.has(rel)) continue;
    const norm = raw.replace(/\r\n/g, "\n");
    let idx = 0;
    for (const match of norm.matchAll(/```(ts|tsx|typescript)\n([\s\S]*?)```/g)) {
      idx += 1;
      snippets.push({ rel, idx, code: match[2] });
    }
  }

  if (snippets.length === 0) return { checked: 0, issues };

  const pkgJsonPath = path.join(repoRoot, "packages", "cinecode", "package.json");
  const pkg = JSON.parse(readFileSync(pkgJsonPath, "utf8"));
  const pathsMap = {};
  for (const [subpath, target] of Object.entries(pkg.exports ?? {})) {
    if (subpath === "./package.json") continue;
    const typesRel = typeof target === "object" && target !== null ? target.types : undefined;
    if (!typesRel) continue;
    const spec = subpath === "." ? "cinecode" : `cinecode/${subpath.slice(2)}`;
    pathsMap[spec] = [path.resolve(repoRoot, "packages", "cinecode", typesRel).replaceAll("\\", "/")];
  }

  const scratch = mkdtempSync(path.join(tmpdir(), "cinecode-doc-snippets-"));
  try {
    writeFileSync(
      path.join(scratch, "cinecode-media.d.ts"),
      'declare module "cinecode:media" {\n  const media: Record<string, { readonly path: string }>;\n  export default media;\n}\n',
      "utf8",
    );
    const files = ["cinecode-media.d.ts"];
    for (let i = 0; i < snippets.length; i += 1) {
      const s = snippets[i];
      if (/\bMath\.random\s*\(/.test(s.code)) {
        issues.push(`${s.rel}#snippet-${s.idx}: Math.random() is forbidden in docs snippets`);
      }
      if (/\/\*(?!\*)/.test(s.code)) {
        issues.push(`${s.rel}#snippet-${s.idx}: multi-line block comment forbidden in docs snippets`);
      }
      const name = `snippet_${String(i + 1).padStart(3, "0")}.mts`;
      writeFileSync(path.join(scratch, name), s.code, "utf8");
      files.push(name);
    }

    const tsconfigPath = path.join(scratch, "tsconfig.json");
    writeFileSync(
      tsconfigPath,
      JSON.stringify(
        {
          compilerOptions: {
            target: "ESNext",
            module: "NodeNext",
            moduleResolution: "NodeNext",
            strict: true,
            noEmit: true,
            skipLibCheck: true,
            erasableSyntaxOnly: true,
            verbatimModuleSyntax: true,
            baseUrl: ".",
            paths: pathsMap,
            types: ["node"],
            typeRoots: [
              path.resolve(repoRoot, "packages/cinecode/node_modules/@types"),
              path.resolve(repoRoot, "node_modules/@types"),
            ],
          },
          include: files,
        },
        null,
        2,
      ),
      "utf8",
    );

    const tsc = createRequire(path.join(repoRoot, "package.json")).resolve("typescript/bin/tsc");
    try {
      execFileSync(process.execPath, [tsc, "--noEmit", "-p", tsconfigPath], { cwd: scratch, encoding: "utf8" });
    } catch (err) {
      issues.push(`TypeScript snippet check failed:\n${err.stdout || err.message}`);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }

  return { checked: snippets.length, issues };
}

export function checkFormatCleanliness(distMap) {
  const issues = [];
  for (const [rel, raw] of distMap.entries()) {
    if (!rel.endsWith(".md")) continue;
    const lines = raw.replace(/\r\n/g, "\n").split("\n");
    let inFence = false;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (/^```/.test(line.trimStart())) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;
      if (/<!--\s*GENERATED:(START|END)/.test(line)) {
        issues.push(`dist/docs/${rel}:${i + 1}: unstripped GENERATED marker`);
      }
      if (/^\s*(import\s+[^;]+from\s+["']|export\s+default\s+)/.test(line)) {
        issues.push(`dist/docs/${rel}:${i + 1}: MDX import/export forbidden in dist/docs`);
      }
      const noInlineCode = line.replace(/`[^`]*`/g, "");
      if (/<(?:[A-Z][A-Za-z0-9]*|div|span|section|Callout|Tabs|Tab)\b[^>]*>/.test(noInlineCode)) {
        issues.push(`dist/docs/${rel}:${i + 1}: raw JSX/HTML tag forbidden in dist/docs`);
      }
    }
    if (inFence) {
      issues.push(`dist/docs/${rel}: unclosed fenced code block`);
    }
  }
  return issues;
}
