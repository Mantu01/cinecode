import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const distTestDir = path.join(pkgDir, "dist-test");

function discoverTests(dir, inTestsDir = false, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      discoverTests(full, inTestsDir || entry.name === "__tests__", out);
    } else if (entry.isFile() && inTestsDir && entry.name.endsWith(".test.js")) {
      out.push(path.relative(pkgDir, full).replaceAll("\\", "/"));
    }
  }
  return out;
}

if (!existsSync(distTestDir)) {
  console.error(`test runner error: ${distTestDir} does not exist. Run "npm run build:test" first.`);
  process.exit(1);
}

const args = process.argv.slice(2);
const flags = [];
const filters = [];
for (const arg of args) {
  if (arg.startsWith("-")) flags.push(arg);
  else filters.push(arg.replaceAll("\\", "/").toLowerCase());
}

const allTests = discoverTests(distTestDir).sort();
const selected =
  filters.length === 0
    ? allTests
    : allTests.filter((file) => {
        const lower = file.toLowerCase();
        return filters.some((filter) => lower.includes(filter));
      });

if (selected.length === 0) {
  console.error(
    filters.length === 0
      ? `no compiled test files found under ${distTestDir}`
      : `no compiled test files matched filter(s): ${filters.join(", ")}`,
  );
  process.exit(1);
}

// Note: relative POSIX paths keep the Windows command line compact and deterministic across shells
const nodeArgs = ["--test", ...flags, ...selected];
const result = spawnSync(process.execPath, nodeArgs, {
  cwd: pkgDir,
  stdio: "inherit",
  env: { ...process.env, CI: process.env.CI ?? "" },
});

if (result.error) {
  console.error(`failed to launch node --test: ${result.error.message}`);
  process.exit(1);
}

process.exit(result.status ?? 1);
