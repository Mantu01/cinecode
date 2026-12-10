import { existsSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ARTIFACT_DIRS = ["dist", "dist-test", ".turbo", "coverage"];
const WORKSPACE_GROUPS = ["packages", "apps", "examples", "example"];

function collectPackageDirs() {
  const dirs = [repoRoot];
  for (const group of WORKSPACE_GROUPS) {
    const groupPath = path.join(repoRoot, group);
    if (!existsSync(groupPath)) continue;
    for (const entry of readdirSync(groupPath, { withFileTypes: true })) {
      if (entry.isDirectory()) dirs.push(path.join(groupPath, entry.name));
    }
  }
  const benchPath = path.join(repoRoot, "bench");
  if (existsSync(benchPath)) dirs.push(benchPath);
  return dirs;
}

let removed = 0;
for (const dir of collectPackageDirs()) {
  for (const artifact of ARTIFACT_DIRS) {
    const target = path.join(dir, artifact);
    if (!existsSync(target)) continue;
    rmSync(target, { recursive: true, force: true });
    removed += 1;
    console.log(`removed ${path.relative(repoRoot, target).replaceAll("\\", "/")}`);
  }
}

console.log(`clean complete: removed ${removed} artifact directories`);
