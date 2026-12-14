import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const packages = [
  path.join(repoRoot, "packages", "cinecode"),
  path.join(repoRoot, "packages", "create-cinecode"),
];

for (const pkgDir of packages) {
  if (!existsSync(path.join(pkgDir, "dist", "esm", "index.js"))) {
    console.error(`missing build for ${path.basename(pkgDir)}; building first`);
    const build = spawnSync(process.execPath, [path.join(pkgDir, "scripts", "build.mjs")], { cwd: pkgDir, stdio: "inherit" });
    if (build.error || (build.status ?? 1) !== 0) process.exit(1);
  }
}

for (const pkgDir of packages) {
  const runner = path.join(pkgDir, "scripts", "run-tests.mjs");
  const result = spawnSync(process.execPath, [runner, ...process.argv.slice(2)], { cwd: pkgDir, stdio: "inherit" });
  if (result.error) {
    console.error(`failed to run ${path.basename(pkgDir)} tests: ${result.error.message}`);
    process.exit(1);
  }
  if ((result.status ?? 1) !== 0) process.exit(result.status ?? 1);
}

process.exit(0);
