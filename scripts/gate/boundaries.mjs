import { execFileSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const depcruiseBin = path.join(root, "node_modules", "dependency-cruiser", "bin", "dependency-cruiser.mjs");
const configPath = path.join(root, ".dependency-cruiser.cjs");
const baselinePath = path.join(root, ".dependency-cruiser-known-violations.json");

function runDepcruise(stdio = "inherit") {
  return execFileSync(
    process.execPath,
    [depcruiseBin, "--config", configPath, "--ignore-known", baselinePath, "--output-type", "err-long", "packages/cinecode/src"],
    { cwd: root, stdio, encoding: "utf8" },
  );
}

if (process.argv.includes("--test-injection")) {
  const fixturePath = path.join(root, "packages", "cinecode", "src", "media", "_boundary-fixture.ts");
  writeFileSync(fixturePath, 'import { runReport } from "../cli/output/run-report.js";\nexport const probe = runReport;\n');
  let caught = false;
  try {
    runDepcruise("pipe");
  } catch (error) {
    const combined = `${error.stdout ?? ""}\n${error.stderr ?? ""}`;
    if (combined.includes("no-cli-from-non-cli") && combined.includes("_boundary-fixture.ts")) {
      caught = true;
    }
  } finally {
    rmSync(fixturePath, { force: true });
  }
  if (!caught) {
    console.error("FAIL: boundary gate did not catch injected rule (a) violation");
    process.exit(1);
  }
  console.log("PASS: boundary gate caught injected rule (a) violation");
  process.exit(0);
}

runDepcruise("inherit");
console.log("boundaries ok: 0 new module boundary violations");
