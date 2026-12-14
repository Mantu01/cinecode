import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkTemplates } from "./generate-templates.mjs";

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const testsDir = path.join(pkgDir, "tests");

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

const templateProblems = checkTemplates();
if (templateProblems.length > 0) {
  console.error(`template drift detected:\n${templateProblems.join("\n")}`);
  process.exit(1);
}
console.log("create-cinecode: templates match canonical sources");

const args = process.argv.slice(2);
const flags = [];
const filters = [];
for (const arg of args) {
  if (arg.startsWith("-")) flags.push(arg);
  else filters.push(arg.replaceAll("\\", "/").toLowerCase());
}

const allTests = discoverTests(testsDir).sort();
const selected =
  filters.length === 0 ? allTests : allTests.filter((file) => filters.some((filter) => file.toLowerCase().includes(filter)));

if (selected.length === 0) {
  console.error(
    filters.length === 0 ? `no test files found under ${testsDir}` : `no test files matched filter(s): ${filters.join(", ")}`,
  );
  process.exit(1);
}

const result = spawnSync(process.execPath, ["--test", ...flags, ...selected], { cwd: pkgDir, stdio: "inherit" });
if (result.error) {
  console.error(`failed to launch node --test: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
