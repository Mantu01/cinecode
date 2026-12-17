import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { MACHINE_SCHEMA_VERSION } from "../../../dist/esm/contracts.js";
import { COMMANDS } from "../../../dist/esm/cli/registry/assemble.js";
import { runCli } from "../../../dist/esm/cli/program.js";

function makeProject(): string {
  const root = mkdtempSync(join(tmpdir(), "cinecode-cli-"));
  mkdirSync(join(root, "src"), { recursive: true });
  mkdirSync(join(root, "media"), { recursive: true });
  writeFileSync(join(root, "src", "main.ts"), "export default {};\n");
  writeFileSync(join(root, "cinecode.config.ts"), "export default { schemaVersion: 2, video: { width: 1280, height: 720, fps: 30 } };\n");
  writeFileSync(join(root, "main.ts"), 'export default { ir: "1", name: "intro", size: "1280x720", fps: 30, tracks: [{ id: "main", clips: [{ type: "solid", color: "#000000" }] }] };\n');
  return root;
}

async function cli(argv: readonly string[]): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCli(["node", "cinecode", ...argv], {
    stdout: (s) => out.push(s),
    stderr: (s) => err.push(s),
  });
  return { code, out: out.join(""), err: err.join("") };
}

test("every command renders --help on stdout with exit 0 and no stderr", async () => {
  for (const spec of COMMANDS) {
    const res = await cli([spec.name, "--help"]);
    assert.equal(res.code, 0, `${spec.name} --help exit code`);
    assert.equal(res.err, "", `${spec.name} --help must not write stderr`);
    assert.ok(res.out.includes("Global Options:"), `${spec.name} --help must list global options`);
    assert.ok(res.out.includes(spec.summary.slice(0, 12)), `${spec.name} --help must include its summary`);
  }
});

test("JSON mode emits exactly one parseable envelope on stdout", async () => {
  const root = makeProject();
  try {
    for (const argv of [
      ["explain", "CC1001", "--json"],
      ["explain", "--list", "--json"],
      ["schema", "air", "--json"],
      ["completion", "bash", "--json"],
      ["license", "--json"],
      ["media", "list", "--root", root, "--json"],
      ["inspect", "--root", root, "--json"],
      ["upgrade", "--root", root, "--dry-run", "--json"],
    ]) {
      const res = await cli(argv);
      assert.equal(res.code, 0, `${argv.join(" ")} failed: ${res.err}`);
      assert.equal(res.out.trim().split('"schemaVersion"').length, 2, `${argv.join(" ")} must emit exactly one envelope`);
      const env = JSON.parse(res.out) as { ok: boolean; schemaVersion: number; command: string };
      assert.equal(env.ok, true, `${argv.join(" ")} envelope ok`);
      assert.equal(env.schemaVersion, MACHINE_SCHEMA_VERSION);
      assert.ok(typeof env.command === "string" && env.command.length > 0);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("unknown commands, flags and error codes fail with usage exit 2 and a coded envelope", async () => {
  const cases: Array<{ argv: string[]; code: string }> = [
    { argv: ["rendr"], code: "CC0001" },
    { argv: ["render", "--totally-unknown"], code: "CC0001" },
    { argv: ["explain", "CC9999"], code: "CC1014" },
  ];
  for (const entry of cases) {
    const res = await cli(entry.argv);
    assert.equal(res.code, 2, `${entry.argv.join(" ")} must exit 2`);
    const parsed = res.out.trim().length > 0 ? JSON.parse(res.out) as { ok: boolean; error?: { code?: string } } : null;
    if (parsed) assert.equal(parsed.ok, false);
    const combined = `${res.out}${res.err}`;
    assert.ok(combined.includes(entry.code), `${entry.argv.join(" ")} must mention ${entry.code}`);
    assert.ok(/Run|help|Choose|Check/.test(combined), `${entry.argv.join(" ")} must give an actionable hint`);
  }
});

test("explain answers every registered error code with a fix hint", async () => {
  const { FIX_HINTS } = await import("../../../dist/esm/errors/catalog.js");
  for (const code of Object.keys(FIX_HINTS)) {
    const res = await cli(["explain", code, "--json"]);
    assert.equal(res.code, 0, `explain ${code} exit code`);
    const env = JSON.parse(res.out) as { ok: boolean; result: { code: string; fixHint: string; docs: string; message: string } };
    assert.equal(env.ok, true, `explain ${code} envelope`);
    assert.equal(env.result.code, code);
    assert.ok(env.result.fixHint.length > 0, `explain ${code} must show a fix hint`);
    assert.ok(env.result.message.length > 0, `explain ${code} must show a message`);
    assert.ok(env.result.docs.endsWith(`messages/${code.toLowerCase()}.md`), `explain ${code} must link its doc page`);
  }
});

test("create accepts --pm yarn in the registry choices", async () => {
  const createSpec = COMMANDS.find((c) => c.name === "create" || (c.aliases ?? []).includes("create"));
  assert.ok(createSpec, "create command (or its alias) must exist");
  const pm = createSpec.options.find((o) => o.name === "pm");
  assert.ok(pm, "create must expose --pm");
  assert.deepEqual([...(pm.choices ?? [])].sort(), ["bun", "npm", "pnpm", "yarn"]);
});
