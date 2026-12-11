import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cinecodeDir = path.join(repoRoot, "packages", "cinecode");
const createDir = path.join(repoRoot, "packages", "create-cinecode");

function binFrom(pkgDir, pkgName, binName = pkgName) {
  const req = createRequire(path.join(pkgDir, "package.json"));
  const pkgJsonPath = req.resolve(`${pkgName}/package.json`);
  const pkg = JSON.parse(readFileSync(pkgJsonPath, "utf8"));
  const rel = typeof pkg.bin === "string" ? pkg.bin : pkg.bin?.[binName];
  if (!rel) throw new Error(`missing bin "${binName}" in ${pkgJsonPath}`);
  return path.resolve(path.dirname(pkgJsonPath), rel);
}

function buildSteps() {
  const cineTsc = binFrom(cinecodeDir, "typescript", "tsc");
  const createTsc = binFrom(createDir, "typescript", "tsc");
  const cineEslint = binFrom(cinecodeDir, "eslint", "eslint");
  const createEslint = binFrom(createDir, "eslint", "eslint");

  const steps = [
    { name: "check-source", args: [path.join(repoRoot, "scripts", "check-source.mjs")], cwd: repoRoot },
    { name: "cinecode:build", args: [path.join(cinecodeDir, "scripts", "build.mjs")], cwd: cinecodeDir },
    { name: "create-cinecode:build", args: [path.join(createDir, "scripts", "build.mjs")], cwd: createDir },
    {
      name: "create-cinecode:templates",
      args: [path.join(createDir, "scripts", "generate-templates.mjs"), "--check"],
      cwd: createDir,
    },
    { name: "cinecode:typecheck", args: [cineTsc, "--noEmit", "-p", "tsconfig.json"], cwd: cinecodeDir },
    { name: "create-cinecode:typecheck", args: [createTsc, "--noEmit", "-p", "tsconfig.json"], cwd: createDir },
    { name: "cinecode:lint", args: [cineEslint, "src"], cwd: cinecodeDir },
    { name: "create-cinecode:lint", args: [createEslint, "src"], cwd: createDir },
    { name: "cinecode:ensure-version", args: [path.join(cinecodeDir, "scripts", "ensure-version.mjs")], cwd: cinecodeDir, group: "tests" },
    { name: "cinecode:build-test", args: [cineTsc, "-p", "tsconfig.test.json"], cwd: cinecodeDir, group: "tests" },
    { name: "cinecode:test", args: [path.join(cinecodeDir, "scripts", "run-tests.mjs")], cwd: cinecodeDir, group: "tests" },
    { name: "create-cinecode:test", args: [path.join(createDir, "scripts", "run-tests.mjs")], cwd: createDir, group: "tests" },
  ];

  const consoleGate = path.join(repoRoot, "scripts", "gate", "console-writes.mjs");
  if (existsSync(consoleGate)) {
    steps.push({ name: "gate:console-writes", args: [consoleGate], cwd: repoRoot, group: "gates" });
  }
  const catchesGate = path.join(repoRoot, "scripts", "gate", "silent-catches.mjs");
  if (existsSync(catchesGate)) {
    steps.push({ name: "gate:silent-catches", args: [catchesGate], cwd: repoRoot, group: "gates" });
  }
  const checkDocs = path.join(repoRoot, "scripts", "check-docs.mjs");
  if (existsSync(checkDocs)) {
    steps.push({ name: "check-docs", args: [checkDocs], cwd: repoRoot, group: "docs" });
  }
  const installGate = path.join(repoRoot, "scripts", "gate", "install-gate.mjs");
  if (existsSync(installGate)) {
    steps.push({ name: "install-gate", args: [installGate], cwd: repoRoot, group: "docs" });
  }

  return steps;
}

const cliArgs = process.argv.slice(2);
const skipTests = cliArgs.includes("--skip-tests");
const continueOnFail = cliArgs.includes("--continue");
const onlyIdx = cliArgs.indexOf("--only");
const onlySet = onlyIdx !== -1 && cliArgs[onlyIdx + 1] ? new Set(cliArgs[onlyIdx + 1].split(",")) : null;

const selected = buildSteps().filter((step) => {
  if (skipTests && step.group === "tests") return false;
  if (onlySet && !onlySet.has(step.name)) return false;
  return true;
});

const results = [];
let failed = false;

for (const step of selected) {
  const started = Date.now();
  console.log(`\n==> [${step.name}]`);
  const res = spawnSync(process.execPath, step.args, { cwd: step.cwd, stdio: "inherit" });
  const code = res.error ? 1 : (res.status ?? 1);
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  results.push({ name: step.name, code, seconds });
  if (code !== 0) {
    failed = true;
    if (!continueOnFail) break;
  }
}

console.log("\nVerification summary:");
for (const entry of results) {
  const status = entry.code === 0 ? "PASS" : `FAIL(${entry.code})`;
  console.log(`  ${status.padEnd(10)} ${entry.name} (${entry.seconds}s)`);
}

process.exit(failed ? 1 : 0);
