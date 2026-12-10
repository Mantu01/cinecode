import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);

function discoverDistTests(pkgDir) {
  const distTestDir = path.join(pkgDir, "dist-test");
  if (!existsSync(distTestDir)) return [];
  const out = [];
  const walk = (dir, inTestsDir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full, inTestsDir || entry.name === "__tests__");
      else if (entry.isFile() && inTestsDir && entry.name.endsWith(".test.js")) {
        out.push(path.relative(pkgDir, full).replaceAll("\\", "/"));
      }
    }
  };
  walk(distTestDir, false);
  return out.sort();
}

function runNode(scriptOrArgs, cwd) {
  const res = spawnSync(process.execPath, scriptOrArgs, { cwd, stdio: "inherit" });
  if (res.error) {
    console.error(`failed to run node ${scriptOrArgs[0]}: ${res.error.message}`);
    return 1;
  }
  return res.status ?? 1;
}

const cwd = process.cwd();
if (path.resolve(cwd) !== repoRoot && existsSync(path.join(cwd, "dist-test"))) {
  const localRunner = path.join(cwd, "scripts", "run-tests.mjs");
  if (existsSync(localRunner)) {
    process.exit(runNode([localRunner, ...args], cwd));
  }
  const tests = discoverDistTests(cwd);
  if (tests.length === 0) {
    console.error(`no compiled test files found under ${path.join(cwd, "dist-test")}`);
    process.exit(1);
  }
  process.exit(runNode(["--test", ...args, ...tests], cwd));
}

const cinecodeDir = path.join(repoRoot, "packages", "cinecode");
if (!existsSync(path.join(cinecodeDir, "dist-test"))) {
  const verCode = runNode([path.join(cinecodeDir, "scripts", "ensure-version.mjs")], cinecodeDir);
  if (verCode !== 0) process.exit(verCode);
  const tscPath = createRequire(path.join(cinecodeDir, "package.json")).resolve("typescript/bin/tsc");
  const tscCode = runNode([tscPath, "-p", "tsconfig.test.json"], cinecodeDir);
  if (tscCode !== 0) process.exit(tscCode);
}

const cinecodeCode = runNode([path.join(cinecodeDir, "scripts", "run-tests.mjs"), ...args], cinecodeDir);
if (cinecodeCode !== 0) process.exit(cinecodeCode);

const hasFilter = args.some((arg) => !arg.startsWith("-"));
if (!hasFilter) {
  const createDir = path.join(repoRoot, "packages", "create-cinecode");
  const createCode = runNode([path.join(createDir, "scripts", "run-tests.mjs"), ...args], createDir);
  if (createCode !== 0) process.exit(createCode);
}

process.exit(0);
