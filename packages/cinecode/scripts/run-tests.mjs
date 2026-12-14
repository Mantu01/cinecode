import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const testsRoot = path.join(pkgDir, "tests");

function discoverTests(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) discoverTests(full, out);
    else if (entry.isFile() && entry.name.endsWith(".test.ts")) {
      out.push(path.relative(pkgDir, full).replaceAll("\\", "/"));
    }
  }
  return out;
}

if (!existsSync(path.join(pkgDir, "dist", "esm", "index.js"))) {
  console.error(`missing ${path.join(pkgDir, "dist", "esm", "index.js")}; run "npm run build" first`);
  process.exit(1);
}

const args = process.argv.slice(2);
const flags = [];
const filters = [];
for (const arg of args) {
  if (arg.startsWith("-")) flags.push(arg);
  else filters.push(arg.replaceAll("\\", "/").toLowerCase());
}

const suites = new Set(["unit", "integration", "golden"]);
const allTests = discoverTests(testsRoot).sort();
const selected =
  filters.length === 0
    ? allTests
    : allTests.filter((file) => {
        const lower = file.toLowerCase();
        return filters.some((filter) =>
          suites.has(filter) ? lower.startsWith(`tests/${filter}/`) : lower.includes(filter),
        );
      });

if (selected.length === 0) {
  console.error(
    filters.length === 0
      ? `no test files found under ${testsRoot}`
      : `no test files matched filter(s): ${filters.join(", ")}`,
  );
  process.exit(1);
}

// Note: relative POSIX paths keep the Windows command line compact and deterministic across shells
const result = spawnSync(process.execPath, ["--test", ...flags, ...selected], {
  cwd: pkgDir,
  stdio: "inherit",
  env: { ...process.env, CI: process.env.CI ?? "" },
});

if (result.error) {
  console.error(`failed to launch node --test: ${result.error.message}`);
  process.exit(1);
}

process.exit(result.status ?? 1);
