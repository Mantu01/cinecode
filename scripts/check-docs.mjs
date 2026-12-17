import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const docsDir = path.join(repoRoot, "docs");
const distRoot = path.join(repoRoot, "packages", "cinecode", "dist");
const distDocsDir = path.join(distRoot, "docs");
const pkgDir = path.join(repoRoot, "packages", "cinecode");

const REQUIRED_DOCS = [
  "index.md",
  "llms.txt",
  "getting-started.md",
  "authoring.md",
  "animation-and-3d.md",
  "audio-and-effects.md",
  "architecture.md",
  "manifest-reference.md",
  "config-reference.md",
  "config-inventory.md",
  "command-reference.md",
  "reference/api.md",
  "reference/cli/index.md",
  "reference/cli/still.md",
  "messages/index.md",
  "messages/cc4012.md",
];

function walkFiles(dir, base = dir) {
  const map = new Map();
  if (!existsSync(dir)) return map;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      for (const [k, v] of walkFiles(full, base)) map.set(k, v);
    } else if (entry.name.endsWith(".md") || entry.name.endsWith(".txt")) {
      const rel = path.relative(base, full).split(path.sep).join("/");
      map.set(rel, readFileSync(full, "utf8").replace(/\r\n/g, "\n"));
    }
  }
  return map;
}

function estimateTokens(text) {
  return Math.ceil(Buffer.byteLength(text, "utf8") / 4);
}

function stripFences(md) {
  return md.replace(/^```[\s\S]*?^```/gm, "");
}

function githubSlugger(md) {
  const counts = new Map();
  const slugs = new Set();
  for (const line of stripFences(md).split("\n")) {
    const match = line.match(/^#{1,6}\s+(.+?)\s*#*$/);
    if (!match) continue;
    const raw = match[1]
      .replace(/`([^`]+)`/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, "")
      .trim()
      .replace(/\s+/g, "-");
    const n = counts.get(raw) ?? 0;
    counts.set(raw, n + 1);
    slugs.add(n === 0 ? raw : `${raw}-${n}`);
  }
  return slugs;
}

function extractLinks(md) {
  const links = [];
  const cleaned = stripFences(md);
  for (const match of cleaned.matchAll(/(?<!!)\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    links.push(match[1]);
  }
  return links;
}

function findTscBin() {
  const candidates = [
    path.join(repoRoot, "node_modules", "typescript", "bin", "tsc"),
    path.join(pkgDir, "node_modules", "typescript", "bin", "tsc"),
  ];
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

if (!existsSync(path.join(distRoot, "esm", "cli", "registry", "assemble.js"))) {
  console.error("check-docs failed: build packages/cinecode first (npm --prefix packages/cinecode run build).");
  process.exit(1);
}

const actualDocs = walkFiles(docsDir);
const actualDist = walkFiles(distDocsDir);
const issues = [];

// 1. Required files + docs <-> dist/docs parity
for (const req of REQUIRED_DOCS) {
  if (!actualDocs.has(req)) issues.push(`[Sync] Missing required docs/${req}`);
  if (!actualDist.has(req)) issues.push(`[Sync] Missing required dist/docs/${req}`);
}
for (const [rel, content] of actualDocs) {
  if (!actualDist.has(rel)) {
    issues.push(`[Sync] Missing dist/docs/${rel}`);
  } else if (actualDist.get(rel) !== content) {
    issues.push(`[Sync] dist/docs/${rel} differs from docs/${rel}`);
  }
}
for (const rel of actualDist.keys()) {
  if (!actualDocs.has(rel)) issues.push(`[Sync] Extra stale dist/docs/${rel}`);
}

// 2. Contract coverage
const pkgJson = JSON.parse(readFileSync(path.join(pkgDir, "package.json"), "utf8"));
const exportSubpaths = Object.keys(pkgJson.exports).filter((k) => k !== "./package.json");
const apiDoc = actualDocs.get("reference/api.md") ?? "";
for (const sub of exportSubpaths) {
  const pkgImport = sub === "." ? "cinecode" : `cinecode/${sub.slice(2)}`;
  if (!apiDoc.includes(`\`${pkgImport}\``)) {
    issues.push(`[Coverage] reference/api.md missing package export \`${pkgImport}\``);
  }
}

const { COMMANDS } = await import(pathToFileURL(path.join(distRoot, "esm", "cli", "registry", "assemble.js")).href);
const cliDoc = actualDocs.get("reference/cli/index.md") ?? "";
const cmdRefDoc = actualDocs.get("command-reference.md") ?? "";
for (const cmd of COMMANDS) {
  if (!cliDoc.includes(cmd.name)) issues.push(`[Coverage] reference/cli/index.md missing command '${cmd.name}'`);
  if (!cmdRefDoc.includes(cmd.name)) issues.push(`[Coverage] command-reference.md missing command '${cmd.name}'`);
}
if (!cmdRefDoc.includes("--list")) issues.push("[Coverage] command-reference.md must document --list");

const { OUTPUT_FORMATS } = await import(pathToFileURL(path.join(distRoot, "esm", "core", "output-plan.js")).href);
const { listPresetIds } = await import(pathToFileURL(path.join(distRoot, "esm", "formats", "video-presets.js")).href);
const archDoc = actualDocs.get("architecture.md") ?? "";
for (const fmt of OUTPUT_FORMATS) {
  if (!archDoc.includes(`\`${fmt}\``)) issues.push(`[Coverage] architecture.md missing output format '${fmt}'`);
}
const presetIds = listPresetIds();
for (const id of presetIds) {
  if (!archDoc.includes(`\`${id}\``)) issues.push(`[Coverage] architecture.md missing platform preset '${id}'`);
}

const { collectSchemaFields } = await import(pathToFileURL(path.join(distRoot, "esm", "config", "json-schema.js")).href);
const schemaPaths = new Set(collectSchemaFields().map((f) => f.path));
const cfgRefDoc = actualDocs.get("config-reference.md") ?? "";
const cfgRefKeys = new Set([...cfgRefDoc.matchAll(/^\| `([^`]+)` \|/gm)].map((m) => m[1]));
for (const key of schemaPaths) {
  if (!cfgRefKeys.has(key)) issues.push(`[Coverage] config-reference.md missing config field '${key}'`);
}
for (const key of cfgRefKeys) {
  if (!schemaPaths.has(key)) issues.push(`[Coverage] config-reference.md has stale config field '${key}'`);
}

const invDoc = actualDocs.get("config-inventory.md") ?? "";
const invTop = invDoc.split("## Removed keys")[0] ?? invDoc;
const invRows = [...invTop.matchAll(/^\| `([^`]+)` \| (.*?) \| (.*?) \|$/gm)];
const invKeys = new Set(invRows.map((m) => m[1]));
for (const key of schemaPaths) {
  if (!invKeys.has(key)) issues.push(`[Coverage] config-inventory.md missing config field '${key}'`);
}
for (const key of invKeys) {
  if (!schemaPaths.has(key)) issues.push(`[Coverage] config-inventory.md has stale config field '${key}'`);
}
for (const [, consumersCell] of invRows) {
  for (const m of consumersCell.matchAll(/`(src\/[^`]+)`/g)) {
    const srcRel = m[1];
    if (!existsSync(path.join(pkgDir, srcRel))) {
      issues.push(`[Coverage] config-inventory.md references missing file ${srcRel}`);
    }
  }
}

const { ErrorMessages } = await import(pathToFileURL(path.join(distRoot, "esm", "errors", "catalog.js")).href);
const errDoc = actualDocs.get("messages/index.md") ?? "";
const errCodes = Object.keys(ErrorMessages);
for (const code of errCodes) {
  if (!errDoc.includes(code)) issues.push(`[Coverage] messages/index.md missing error code '${code}'`);
}

// 3. Links, anchors, llms.txt & cleanliness
const markdownTargets = [
  ...[...actualDocs.keys()].filter((k) => k.endsWith(".md")).map((k) => path.join(docsDir, k)),
  ...[...actualDist.keys()].filter((k) => k.endsWith(".md")).map((k) => path.join(distDocsDir, k)),
  path.join(repoRoot, "README.md"),
  path.join(pkgDir, "README.md"),
  path.join(repoRoot, "AGENTS.md"),
];
const slugCache = new Map();
function getSlugs(filePath) {
  if (!slugCache.has(filePath)) {
    slugCache.set(filePath, githubSlugger(readFileSync(filePath, "utf8").replace(/\r\n/g, "\n")));
  }
  return slugCache.get(filePath);
}

for (const filePath of markdownTargets) {
  if (!existsSync(filePath)) continue;
  const content = readFileSync(filePath, "utf8").replace(/\r\n/g, "\n");
  const relLabel = path.relative(repoRoot, filePath).split(path.sep).join("/");
  for (const forbidden of ["../../docs/", "scripts/docs/", "generate-docs.mjs"]) {
    if (content.includes(forbidden)) issues.push(`[Cleanliness] ${relLabel} contains forbidden '${forbidden}'`);
  }
  for (const href of extractLinks(content)) {
    if (/^(?:https?:|mailto:|file:)/.test(href)) continue;
    const hashIdx = href.indexOf("#");
    const targetRel = hashIdx === -1 ? href : href.slice(0, hashIdx);
    const anchor = hashIdx === -1 ? "" : href.slice(hashIdx + 1);
    const targetFile = targetRel ? path.resolve(path.dirname(filePath), targetRel) : filePath;
    if (!existsSync(targetFile)) {
      issues.push(`[Links] ${relLabel} broken link '${href}'`);
      continue;
    }
    if (anchor && targetFile.endsWith(".md")) {
      const slugs = getSlugs(targetFile);
      if (!slugs.has(anchor)) {
        issues.push(`[Anchors] ${relLabel} broken anchor '${href}'`);
      }
    }
  }
}

const llmsTxt = actualDocs.get("llms.txt") ?? "";
const llmsLinked = new Set([...llmsTxt.matchAll(/^- \[([^\]]+)\]\(([^)]+)\):\s*(.+)$/gm)].map((m) => m[2].trim()));
for (const rel of actualDocs.keys()) {
  if (rel.endsWith(".md") && !llmsLinked.has(rel)) {
    issues.push(`[Links] docs/llms.txt missing entry for '${rel}'`);
  }
}

// 4. Token budgets
const canonicalAgents = path.join(repoRoot, "packages", "create-cinecode", "templates", "canonical", "AGENTS.md");
if (!existsSync(canonicalAgents)) {
  issues.push("[Budget] Missing templates/canonical/AGENTS.md");
} else {
  const tokens = estimateTokens(readFileSync(canonicalAgents, "utf8"));
  if (tokens > 120) issues.push(`[Budget] templates/canonical/AGENTS.md is ${tokens} tokens (limit 120)`);
}
const indexTokens = estimateTokens(actualDocs.get("index.md") ?? "");
if (indexTokens > 700) issues.push(`[Budget] docs/index.md is ${indexTokens} tokens (limit 700)`);
const llmsTokens = estimateTokens(llmsTxt);
if (llmsTokens > 3500) issues.push(`[Budget] docs/llms.txt is ${llmsTokens} tokens (limit 3500)`);

// 5. TypeScript snippet compilation
const snippets = [];
for (const [rel, content] of actualDocs) {
  if (!rel.endsWith(".md")) continue;
  let idx = 0;
  for (const match of content.matchAll(/^```(?:ts|typescript)([^\n]*)\n([\s\S]*?)^```/gm)) {
    idx += 1;
    const tag = (match[1] ?? "").trim();
    const code = match[2] ?? "";
    if (tag.includes("no-compile")) continue;
    if (code.includes("Math.random(")) issues.push(`[Snippets] docs/${rel}#${idx} uses forbidden Math.random()`);
    snippets.push({ name: `${rel.replace(/[^a-zA-Z0-9]+/g, "_")}_${idx}.ts`, rel, idx, code });
  }
}

if (snippets.length > 0) {
  const tscBin = findTscBin();
  if (!tscBin) {
    issues.push("[Snippets] Unable to locate TypeScript compiler binary (tsc)");
  } else {
    const snippetDir = mkdtempSync(path.join(tmpdir(), "cinecode-doc-snippets-"));
    try {
      const pathsMap = {};
      for (const [sub, target] of Object.entries(pkgJson.exports)) {
        if (sub === "./package.json" || typeof target !== "object" || !target.types) continue;
        const pkgName = sub === "." ? "cinecode" : `cinecode/${sub.slice(2)}`;
        pathsMap[pkgName] = [path.join(pkgDir, target.types).split(path.sep).join("/")];
      }
      writeFileSync(
        path.join(snippetDir, "tsconfig.json"),
        JSON.stringify(
          {
            compilerOptions: {
              target: "ES2023",
              module: "NodeNext",
              moduleResolution: "NodeNext",
              strict: true,
              noEmit: true,
              skipLibCheck: true,
              baseUrl: ".",
              paths: pathsMap,
            },
            include: ["./*.ts", "./*.d.ts"],
          },
          null,
          2,
        ),
        "utf8",
      );
      writeFileSync(
        path.join(snippetDir, "media.d.ts"),
        'declare module "cinecode:media" {\n  const media: Record<string, string>;\n  export default media;\n}\n',
        "utf8",
      );
      for (const s of snippets) writeFileSync(path.join(snippetDir, s.name), `${s.code}\n`, "utf8");
      try {
        execFileSync(process.execPath, [tscBin, "-p", snippetDir], { encoding: "utf8", stdio: "pipe" });
      } catch (err) {
        const out = String(err.stdout || err.stderr || err.message || "");
        for (const line of out.split(/\r?\n/).filter(Boolean).slice(0, 20)) {
          issues.push(`[Snippets] ${line}`);
        }
      }
    } finally {
      rmSync(snippetDir, { recursive: true, force: true });
    }
  }
}

if (issues.length > 0) {
  console.error(`check-docs failed (${issues.length} issue(s)):\n${issues.slice(0, 40).map((i) => `  - ${i}`).join("\n")}`);
  process.exit(1);
}

console.log(
  `check-docs ok: ${actualDocs.size} docs, ${actualDist.size} dist/docs, ${exportSubpaths.length} API exports, ${COMMANDS.length} CLI commands, ${OUTPUT_FORMATS.length} formats, ${presetIds.length} presets, ${schemaPaths.size} config keys, ${errCodes.length} error codes, ${snippets.length} TS snippets`,
);
