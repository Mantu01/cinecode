import assert from "node:assert/strict";
import test from "node:test";
import { COMMANDS } from "../registry/assemble.js";
import { generateCompletionScript } from "../commands/completion.js";
import { runCli } from "../program.js";

test("CLI surface has at most 14 commands and render has at most 12 named flags", () => {
  assert.ok(COMMANDS.length <= 14, `expected <= 14 commands, got ${COMMANDS.length}`);
  const renderSpec = COMMANDS.find((c) => c.name === "render");
  assert.ok(renderSpec);
  assert.ok(renderSpec.options.length <= 12, `expected <= 12 render flags, got ${renderSpec.options.length}`);
});

test("explain, schema, and completion commands work and produce valid output", async () => {
  const outExplain: string[] = [];
  const code1 = await runCli(["node", "cinecode", "explain", "CC4012", "--json"], {
    stdout: (s) => outExplain.push(s),
    stderr: () => {},
  });
  assert.equal(code1, 0);
  const env1 = JSON.parse(outExplain.join(""));
  assert.equal(env1.ok, true);
  assert.equal(env1.result.code, "CC4012");
  assert.ok(typeof env1.result.fixHint === "string" && env1.result.fixHint.length > 0);
  assert.equal(env1.result.docs, "docs/error-codes.md#cc4012");

  const outSchema: string[] = [];
  const code2 = await runCli(["node", "cinecode", "schema", "config", "--json"], {
    stdout: (s) => outSchema.push(s),
    stderr: () => {},
  });
  assert.equal(code2, 0);
  const env2 = JSON.parse(outSchema.join(""));
  assert.equal(env2.ok, true);
  assert.equal(env2.result.kind, "config");
  assert.ok(env2.result.schema && typeof env2.result.schema === "object");

  for (const shell of ["bash", "zsh", "fish", "powershell"] as const) {
    const script = generateCompletionScript(shell);
    assert.ok(script.includes("cinecode"));
    assert.ok(script.includes("render"));
  }
});

test("--help and --licence flags work cleanly", async () => {
  const outHelp: string[] = [];
  const codeHelp = await runCli(["node", "cinecode", "--help"], {
    stdout: (s) => outHelp.push(s),
    stderr: () => {},
  });
  assert.equal(codeHelp, 0);
  assert.ok(outHelp.join("").includes("render"));

  const outLic: string[] = [];
  const codeLic = await runCli(["node", "cinecode", "--licence"], {
    stdout: (s) => outLic.push(s),
    stderr: () => {},
  });
  assert.equal(codeLic, 0);
  assert.ok(outLic.join("").includes("MIT"));
});
