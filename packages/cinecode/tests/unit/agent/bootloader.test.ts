import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { runCli } from "../../../dist/esm/cli/program.js";
import {
  AGENT_BOOTLOADER_BEGIN,
  AGENT_BOOTLOADER_BLOCK,
  AGENT_BOOTLOADER_END,
  AGENT_BOOTLOADER_MAX_TOKENS,
  estimateTokens,
  upsertAgentBootloader,
} from "../../../dist/esm/agent/bootloader.js";

test("AGENT_BOOTLOADER_BLOCK stays within 120 tokens and carries 3-hop resolve protocol", () => {
  const tokens = estimateTokens(AGENT_BOOTLOADER_BLOCK);
  assert.ok(tokens <= AGENT_BOOTLOADER_MAX_TOKENS, `expected <= ${AGENT_BOOTLOADER_MAX_TOKENS} tokens, got ${tokens}`);
  assert.ok(AGENT_BOOTLOADER_BLOCK.includes(AGENT_BOOTLOADER_BEGIN));
  assert.ok(AGENT_BOOTLOADER_BLOCK.includes(AGENT_BOOTLOADER_END));
  assert.ok(AGENT_BOOTLOADER_BLOCK.includes("require.resolve('cinecode/package.json')"));
  assert.ok(AGENT_BOOTLOADER_BLOCK.includes("llms.txt"));
  assert.ok(AGENT_BOOTLOADER_BLOCK.includes("agentRules: false"));
});

test("upsertAgentBootloader creates AGENTS.md cleanly and stays idempotent", () => {
  const root = mkdtempSync(join(tmpdir(), "cinecode-bootloader-create-"));
  try {
    const first = upsertAgentBootloader(root);
    assert.equal(first.created, true);
    assert.equal(first.changed, true);
    assert.equal(first.skipped, false);
    assert.equal(readFileSync(first.path, "utf8"), `${AGENT_BOOTLOADER_BLOCK}\n`);

    const second = upsertAgentBootloader(root);
    assert.equal(second.created, false);
    assert.equal(second.changed, false);
    assert.equal(second.skipped, false);
    assert.equal(readFileSync(second.path, "utf8"), `${AGENT_BOOTLOADER_BLOCK}\n`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("upsertAgentBootloader preserves surrounding user rules, updates stale markers, and deduplicates legacy guides", () => {
  const root = mkdtempSync(join(tmpdir(), "cinecode-bootloader-merge-"));
  const agentsPath = join(root, "AGENTS.md");
  try {
    const legacy = [
      "# Team Custom Header",
      "",
      "Always keep 24fps on promo timelines.",
      "",
      "# Cinecode Project Agent Guide",
      "",
      "## Layout & Roots",
      "- `main.ts` / `main.js`: single-file entry exporting `compose(...)`.",
      "",
      "## Rules",
      "- Never fabricate placeholder assets; use `cinecode:media` or procedural shapes/solids.",
      "",
      "<!-- BEGIN:cinecode-agent-rules -->",
      "stale bootloader rules",
      "<!-- END:cinecode-agent-rules -->",
      "",
      "<!-- BEGIN:cinecode-agent-rules -->",
      "duplicate stale block",
      "<!-- END:cinecode-agent-rules -->",
      "",
      "## Custom Footer",
      "Do not touch assets/brand.svg.",
    ].join("\n");

    writeFileSync(agentsPath, legacy, "utf8");
    const result = upsertAgentBootloader(root);
    assert.equal(result.changed, true);

    const updated = readFileSync(agentsPath, "utf8");
    assert.ok(updated.includes("# Team Custom Header"));
    assert.ok(updated.includes("Always keep 24fps on promo timelines."));
    assert.ok(updated.includes("## Custom Footer"));
    assert.ok(updated.includes("Do not touch assets/brand.svg."));
    assert.equal(updated.includes("# Cinecode Project Agent Guide"), false);
    assert.equal(updated.includes("stale bootloader rules"), false);
    assert.equal(updated.includes("duplicate stale block"), false);
    assert.equal(updated.split(AGENT_BOOTLOADER_BEGIN).length - 1, 1);
    assert.equal(updated.split(AGENT_BOOTLOADER_END).length - 1, 1);

    const third = upsertAgentBootloader(root);
    assert.equal(third.changed, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("upsertAgentBootloader honors agentRules: false via options, config, or package.json", () => {
  const root1 = mkdtempSync(join(tmpdir(), "cinecode-bootloader-optout1-"));
  const root2 = mkdtempSync(join(tmpdir(), "cinecode-bootloader-optout2-"));
  const root3 = mkdtempSync(join(tmpdir(), "cinecode-bootloader-optout3-"));
  try {
    const r1 = upsertAgentBootloader(root1, { agentRules: false });
    assert.equal(r1.skipped, true);
    assert.equal(r1.reason, "opt-out");
    assert.equal(r1.changed, false);

    writeFileSync(join(root2, "cinecode.config.ts"), "export default { schemaVersion: 2, agentRules: false };\n", "utf8");
    const r2 = upsertAgentBootloader(root2);
    assert.equal(r2.skipped, true);
    assert.equal(r2.changed, false);

    writeFileSync(join(root3, "package.json"), JSON.stringify({ name: "x", cinecode: { agentRules: false } }), "utf8");
    const r3 = upsertAgentBootloader(root3);
    assert.equal(r3.skipped, true);
    assert.equal(r3.changed, false);
  } finally {
    rmSync(root1, { recursive: true, force: true });
    rmSync(root2, { recursive: true, force: true });
    rmSync(root3, { recursive: true, force: true });
  }
});

test("cinecode upgrade --write updates AGENTS.md bootloader and honors agentRules: false", async () => {
  const root = mkdtempSync(join(tmpdir(), "cinecode-upgrade-bootloader-"));
  const optOutRoot = mkdtempSync(join(tmpdir(), "cinecode-upgrade-optout-"));
  try {
    writeFileSync(
      join(root, "cinecode.json"),
      JSON.stringify({ schemaVersion: 2, video: { width: 1280, height: 720, fps: 30 } }),
      "utf8",
    );
    const code1 = await runCli(["node", "cinecode", "upgrade", "--root", root, "--write", "--json"], {
      stdout: () => {},
      stderr: () => {},
    });
    assert.equal(code1, 0);
    const agents = readFileSync(join(root, "AGENTS.md"), "utf8");
    assert.ok(agents.includes(AGENT_BOOTLOADER_BEGIN));
    assert.ok(estimateTokens(agents.trim()) <= AGENT_BOOTLOADER_MAX_TOKENS);

    writeFileSync(
      join(optOutRoot, "cinecode.json"),
      JSON.stringify({ schemaVersion: 2, agentRules: false }),
      "utf8",
    );
    const code2 = await runCli(["node", "cinecode", "upgrade", "--root", optOutRoot, "--write", "--json"], {
      stdout: () => {},
      stderr: () => {},
    });
    assert.equal(code2, 0);
    assert.throws(() => readFileSync(join(optOutRoot, "AGENTS.md"), "utf8"));
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(optOutRoot, { recursive: true, force: true });
  }
});
