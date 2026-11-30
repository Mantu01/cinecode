import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

// Note: version.generated.ts is emitted at build time and explicitly ignored per docs/policy.md.
const ALLOWED_IGNORED = new Set(["packages/cinecode/src/version.generated.ts"]);
const TEMPLATE_RUNTIME_DIR = /^packages\/[^/]+\/templates\/[^/]+\/(?:node_modules|dist|\.cinecode|verify-cache)\//;

function collectTargets() {
  const targets = [];
  const packagesDir = path.join(root, "packages");
  if (existsSync(packagesDir)) {
    for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      for (const sub of ["src", "templates"]) {
        const candidate = path.join(packagesDir, entry.name, sub);
        if (existsSync(candidate)) targets.push(`packages/${entry.name}/${sub}`);
      }
    }
  }
  for (const dir of ["scripts", "docs"]) {
    if (existsSync(path.join(root, dir))) targets.push(dir);
  }
  return targets;
}

export function findIgnoredSources() {
  const targets = collectTargets();
  if (targets.length === 0) return [];
  const out = execFileSync(
    "git",
    ["ls-files", "--others", "--ignored", "--exclude-standard", "--", ...targets],
    { cwd: root, encoding: "utf8" },
  );
  return out
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/\\/g, "/"))
    .filter((line) => line.length > 0)
    .filter((line) => !ALLOWED_IGNORED.has(line) && !TEMPLATE_RUNTIME_DIR.test(line));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const ignored = findIgnoredSources();
  if (ignored.length > 0) {
    console.error("FAILED: Ignored file(s) found under tracked source roots:");
    for (const file of ignored) {
      console.error(`  - ${file}`);
    }
    console.error("fix: anchor the matching .gitignore rule or track the file.");
    process.exit(1);
  }
  console.log("ignored-sources ok: 0 ignored source files under packages/*/src, packages/*/templates, scripts, docs");
}
