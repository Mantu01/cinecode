import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { MACHINE_SCHEMA_VERSION } from "../../../dist/esm/contracts.js";
import { COMMANDS } from "../../../dist/esm/cli/registry/assemble.js";
import type { OptionGroup } from "../../../dist/esm/cli/registry/types.js";
import type { RenderCliOptions } from "../../../dist/esm/cli/pipeline/render-run.js";
import { generateCompletionScript } from "../../../dist/esm/cli/commands/completion.js";
import { runCli } from "../../../dist/esm/cli/program.js";

type RenderOptionKey = keyof Omit<RenderCliOptions, "config" | "root" | "verbose" | "cache">;

const RENDER_OPTION_KEYS: Record<RenderOptionKey, true> = {
  file: true,
  composition: true,
  timeline: true,
  scene: true,
  all: true,
  preview: true,
  fps: true,
  resolution: true,
  width: true,
  height: true,
  range: true,
  out: true,
  from: true,
  to: true,
  concurrency: true,
  noCache: true,
  fresh: true,
  resume: true,
  overwrite: true,
  dryRun: true,
  explain: true,
  seed: true,
  quality: true,
  codec: true,
  crf: true,
  format: true,
  alpha: true,
  twoPass: true,
  bitrate: true,
  withAudio: true,
  audioCodec: true,
  audioBitrate: true,
  colorManagement: true,
  memoryBudget: true,
  allowInvalid: true,
  strict: true,
  gifQuality: true,
  gifDither: true,
  gifMaxFrames: true,
  lut: true,
  noEffects: true,
  effects: true,
  preset: true,
  deterministic: true,
  chunkSize: true,
  hardwareAcceleration: true,
  listPresets: true,
  encoderPreset: true,
  maxPages: true,
  profile: true,
};

function makeTempProject(): string {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-cli-coherence-"));
  mkdirSync(join(dir, "src"), { recursive: true });
  mkdirSync(join(dir, "media"), { recursive: true });
  writeFileSync(join(dir, "cinecode.config.ts"), 'export default { schemaVersion: 2, video: { width: 1280, height: 720, fps: 30 } };\n');
  writeFileSync(join(dir, "main.ts"), 'export default { ir: "1", name: "intro", size: "1280x720", fps: 30, tracks: [{ id: "main", clips: [{ type: "solid", color: "#000000" }] }] };\n');
  return dir;
}

test("CLI Coherence: all canonical commands and RenderCliOptions are declared in CommandSpec[]", () => {
  const names = new Set(COMMANDS.map((c) => c.name));
  for (const required of ["dev", "preview", "render", "still", "export", "media", "validate", "clean", "init", "doctor", "inspect", "plugin", "compare", "upgrade", "schema", "explain", "completion"]) {
    assert.ok(names.has(required), `missing CommandSpec for '${required}'`);
  }

  const renderSpec = COMMANDS.find((c) => c.name === "render")!;
  const declaredRenderOpts = new Set(renderSpec.options.map((o) => o.name));
  for (const key of Object.keys(RENDER_OPTION_KEYS)) {
    assert.ok(declaredRenderOpts.has(key), `RenderCliOptions key '${key}' missing from render CommandSpec.options`);
  }

  const devSpec = COMMANDS.find((c) => c.name === "dev")!;
  const devOpts = new Set(devSpec.options.map((o) => o.name));
  for (const key of ["file", "composition", "timeline", "scene", "readonly", "effects", "preview", "port", "host"]) {
    assert.ok(devOpts.has(key), `dev missing option '${key}'`);
  }

  const stillSpec = COMMANDS.find((c) => c.name === "still")!;
  const stillOpts = new Set(stillSpec.options.map((o) => o.name));
  for (const key of ["timeline", "scene", "resolution", "width", "height", "transparent", "quality", "seed"]) {
    assert.ok(stillOpts.has(key), `still missing option '${key}'`);
  }

  const previewSpec = COMMANDS.find((c) => c.name === "preview")!;
  assert.ok(previewSpec.options.some((o) => o.name === "port"));
  const exportSpec = COMMANDS.find((c) => c.name === "export")!;
  for (const key of ["target", "timeline", "scene", "file", "embedAssets", "optimize", "pages", "dpi", "out"]) {
    assert.ok(exportSpec.options.some((o) => o.name === key), `export missing option '${key}'`);
  }
  const mediaSpec = COMMANDS.find((c) => c.name === "media")!;
  assert.ok(mediaSpec.aliases?.includes("media:list"));
  assert.ok(mediaSpec.aliases?.includes("media:download"));
  const upgradeSpec = COMMANDS.find((c) => c.name === "upgrade")!;
  for (const key of ["write", "dryRun", "from", "to", "config", "root", "confirm"]) {
    assert.ok(upgradeSpec.options.some((o) => o.name === key), `upgrade missing option '${key}'`);
  }
});

test("CLI Coherence: every CommandSpec option group renders cleanly in --help", async () => {
  for (const cmdName of ["render", "dev", "preview", "still", "export", "media", "upgrade"]) {
    const spec = COMMANDS.find((c) => c.name === cmdName)!;
    const expectedGroups = new Set<OptionGroup>(
      spec.options.filter((o) => !o.hidden && o.group).map((o) => o.group!),
    );
    const out: string[] = [];
    const code = await runCli(["node", "cinecode", cmdName, "--help"], {
      stdout: (s) => out.push(s),
      stderr: () => {},
    });
    assert.equal(code, 0, `${cmdName} --help failed`);
    const helpText = out.join("");
    for (const group of expectedGroups) {
      assert.ok(helpText.includes(`${group} Options:`), `${cmdName} --help missing header '${group} Options:'`);
    }
    assert.ok(helpText.includes("Global Options:"), `${cmdName} --help missing 'Global Options:'`);
  }
});

test("CLI Coherence: media list/search/inspect, media:list, preview/export --help, export json, and upgrade --dry-run work", async () => {
  const root = makeTempProject();
  const svgFile = join(root, "media", "badge.svg");
  writeFileSync(svgFile, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>\n');
  try {
    for (const argv of [
      ["node", "cinecode", "preview", "--help"],
      ["node", "cinecode", "export", "--help"],
    ]) {
      const out: string[] = [];
      const err: string[] = [];
      const code = await runCli(argv, { stdout: (s) => out.push(s), stderr: (s) => err.push(s) });
      assert.equal(code, 0, `${argv.join(" ")} failed: ${err.join("")}`);
      assert.equal(err.join(""), "");
      assert.ok(out.join("").includes("Global Options:"));
    }

    for (const argv of [
      ["node", "cinecode", "media", "list", "--root", root, "--json"],
      ["node", "cinecode", "media:list", "--root", root, "--json"],
      ["node", "cinecode", "media", "search", "badge", "--root", root, "--json"],
      ["node", "cinecode", "media", "inspect", svgFile, "--json"],
      ["node", "cinecode", "export", "--root", root, "--target", "json", "--dry-run", "--json"],
      ["node", "cinecode", "export", "--root", root, "--target", "json", "--json"],
      ["node", "cinecode", "upgrade", "--root", root, "--dry-run", "--json"],
    ]) {
      const out: string[] = [];
      const err: string[] = [];
      const code = await runCli(argv, {
        stdout: (s) => out.push(s),
        stderr: (s) => err.push(s),
      });
      assert.equal(code, 0, `${argv.join(" ")} failed: ${err.join("")}`);
      const parsed = JSON.parse(out.join(""));
      assert.equal(parsed.ok, true);
      assert.equal(parsed.schemaVersion, MACHINE_SCHEMA_VERSION);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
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
  assert.equal(env1.result.docs, "messages/cc4012.md");

  const outExplainList: string[] = [];
  const codeList = await runCli(["node", "cinecode", "explain", "--list", "--json"], {
    stdout: (s) => outExplainList.push(s),
    stderr: () => {},
  });
  assert.equal(codeList, 0);
  const envList = JSON.parse(outExplainList.join(""));
  assert.equal(envList.ok, true);
  assert.equal(envList.result.mode, "list");
  assert.ok(Array.isArray(envList.result.errors) && envList.result.errors.length >= 90);
  assert.ok(Array.isArray(envList.result.topics) && envList.result.topics.length > 0);

  const outExplainTopic: string[] = [];
  const codeTopic = await runCli(["node", "cinecode", "explain", "still", "--json"], {
    stdout: (s) => outExplainTopic.push(s),
    stderr: () => {},
  });
  assert.equal(codeTopic, 0);
  const envTopic = JSON.parse(outExplainTopic.join(""));
  assert.equal(envTopic.ok, true);
  assert.ok(typeof envTopic.result.docsPath === "string" && envTopic.result.docsPath.endsWith("still.md"));
  assert.ok(typeof envTopic.result.content === "string" && envTopic.result.content.includes("still"));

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

  const outSchemaAir: string[] = [];
  const codeAir = await runCli(["node", "cinecode", "schema", "air", "--json"], {
    stdout: (s) => outSchemaAir.push(s),
    stderr: () => {},
  });
  assert.equal(codeAir, 0);
  const envAir = JSON.parse(outSchemaAir.join(""));
  assert.equal(envAir.ok, true);
  assert.equal(envAir.result.kind, "air");
  assert.ok(envAir.result.schema && typeof envAir.result.schema === "object");

  for (const shell of ["bash", "zsh", "fish", "powershell"] as const) {
    const script = generateCompletionScript(shell);
    assert.ok(script.includes("cinecode"));
    assert.ok(script.includes("render"));
    assert.ok(script.includes("preview"));
    assert.ok(script.includes("export"));
    assert.ok(script.includes("media"));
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
