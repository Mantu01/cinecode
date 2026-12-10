import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkTemplates } from "./generate-templates.mjs";

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function discoverTests(dir, ext, inTestsDir = false, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      discoverTests(full, ext, inTestsDir || entry.name === "__tests__", out);
    } else if (entry.isFile() && inTestsDir && entry.name.endsWith(ext)) {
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

const distTests = discoverTests(path.join(pkgDir, "dist-test"), ".test.js");
const sourceTests = distTests.length > 0 ? distTests : discoverTests(path.join(pkgDir, "src"), ".test.ts");
const allTests = sourceTests.sort();

const selected =
  filters.length === 0
    ? allTests
    : allTests.filter((file) => {
        const lower = file.toLowerCase();
        return filters.some((filter) => lower.includes(filter));
      });

if (filters.length > 0 && selected.length === 0) {
  console.error(`no test files matched filter(s): ${filters.join(", ")}`);
  process.exit(1);
}

if (selected.length === 0) {
  console.log("create-cinecode: template checks passed (0 test files present)");
  process.exit(0);
}

const result = spawnSync(process.execPath, ["--test", ...flags, ...selected], {
  cwd: pkgDir,
  stdio: "inherit",
});
if (result.error) {
  console.error(`failed to launch node --test: ${result.error.message}`);
  process.exit(1);
}

process.exit(result.status ?? 1);
