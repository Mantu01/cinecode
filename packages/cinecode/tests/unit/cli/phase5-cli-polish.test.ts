import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../../../..");
const distCliDir = resolve(repoRoot, "packages/cinecode/dist/esm/cli");
const distLoaderDir = resolve(repoRoot, "packages/cinecode/dist/esm/loader");

const { runCli } = await import(pathToFileURL(join(distCliDir, "program.js")).href) as {
  runCli: (
    argv?: readonly string[],
    options?: {
      cwd?: string;
      stdout?: (text: string) => void;
      stderr?: (text: string) => void;
      stderrIsTTY?: boolean;
    },
  ) => Promise<number>;
};

const { resolveScaffoldRunner } = await import(pathToFileURL(join(distCliDir, "commands/create.js")).href) as {
  resolveScaffoldRunner: (options?: {
    allowNpx?: boolean;
    disableLocal?: boolean;
  }) => { cmd: string; baseArgs: string[] };
};

const { renderCommand } = await import(pathToFileURL(join(distCliDir, "commands/render.js")).href) as {
  renderCommand: (
    rawOptions: Record<string, unknown>,
    context?: Record<string, unknown>,
  ) => Promise<void>;
};

const { compose, solid } = await import(pathToFileURL(resolve(repoRoot, "packages/cinecode/dist/esm/index.js")).href) as {
  compose: (spec: Record<string, unknown>, children: unknown[]) => unknown;
  solid: (color: string) => { for: (dur: number) => unknown };
};

function createCapturedRunner(cwd?: string, stderrIsTTY = false) {
  let stdout = "";
  let stderr = "";
  return {
    get stdout() {
      return stdout;
    },
    get stderr() {
      return stderr;
    },
    run: (args: string[]) =>
      runCli(["node", "cinecode", ...args], {
        cwd,
        stderrIsTTY,
        stdout: (chunk) => {
          stdout += chunk;
        },
        stderr: (chunk) => {
          stderr += chunk;
        },
      }),
  };
}

test("5.1 lazy capability loading: non-render and --help invocations load neither ts-hook nor @napi-rs/canvas", () => {
  const probeScript = [
    `import { runCli } from ${JSON.stringify(pathToFileURL(join(distCliDir, "program.js")).href)};`,
    `import { getModuleHookStats } from ${JSON.stringify(pathToFileURL(join(distLoaderDir, "index.js")).href)};`,
    `const noop = () => {};`,
    `await runCli(["node", "cinecode", "schema", "--json"], { stdout: noop, stderr: noop });`,
    `await runCli(["node", "cinecode", "explain", "CC1001", "--json"], { stdout: noop, stderr: noop });`,
    `await runCli(["node", "cinecode", "render", "--help"], { stdout: noop, stderr: noop });`,
    `await runCli(["node", "cinecode", "--help"], { stdout: noop, stderr: noop });`,
    `const stats = getModuleHookStats();`,
    `const loadedCanvas = process.moduleLoadList.some((m) => m.includes("@napi-rs") || m.includes("skia"));`,
    `console.log(JSON.stringify({ registered: stats.registered, loadedCanvas }));`,
  ].join("\n");

  const output = execFileSync(process.execPath, ["--input-type=module", "-e", probeScript], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  const parsed = JSON.parse(output.trim()) as { registered: boolean; loadedCanvas: boolean };
  assert.equal(parsed.registered, false);
  assert.equal(parsed.loadedCanvas, false);
});

test("5.2 bare overview is categorized, suppresses duplicate cinecode banner, and --json emits one clean envelope", async () => {
  const human = createCapturedRunner(repoRoot, true);
  const codeHuman = await human.run([]);
  assert.equal(codeHuman, 0);
  assert.match(human.stdout, /Authoring & Scaffold:/);
  assert.match(human.stdout, /Live Preview & Inspection:/);
  assert.match(human.stdout, /Rendering & Export:/);
  assert.match(human.stdout, /Diagnostics & Cleanup:/);
  assert.equal(human.stdout.includes("cinecode cinecode"), false);
  assert.equal(human.stderr.includes("cinecode cinecode"), false);

  const schemaTty = createCapturedRunner(repoRoot, true);
  const codeSchema = await schemaTty.run(["schema"]);
  assert.equal(codeSchema, 0);
  assert.equal(schemaTty.stderr.includes("cinecode cinecode"), false);

  const machine = createCapturedRunner(repoRoot, false);
  const codeJson = await machine.run(["--json"]);
  assert.equal(codeJson, 0);
  assert.equal(machine.stderr, "");
  const envelope = JSON.parse(machine.stdout.trim()) as {
    ok: boolean;
    command: string;
    result: { version: string; commands: string[] };
  };
  assert.equal(envelope.ok, true);
  assert.equal(envelope.command, "cinecode");
  assert.ok(envelope.result.commands.includes("render"));
  assert.ok(envelope.result.commands.includes("init"));
});

test("5.3 standardized clean formatting renders table/pills in human mode and strict JSON envelope in --json mode", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-phase5-clean-"));
  try {
    mkdirSync(join(dir, ".cinecode", "cache"), { recursive: true });
    writeFileSync(join(dir, ".cinecode", "cache", "item.bin"), "x", "utf8");
    mkdirSync(join(dir, "src"), { recursive: true });
    mkdirSync(join(dir, "media"), { recursive: true });
    writeFileSync(join(dir, "src", "intro.ts"), "export default {};\n", "utf8");
    writeFileSync(
      join(dir, "cinecode.config.ts"),
      'export default { project: { outputDir: "./output", cacheDir: "./.cinecode/cache" } };\n',
      "utf8",
    );
    writeFileSync(
      join(dir, "main.ts"),
      'export default { ir: "1", name: "intro", size: "1280x720", fps: 30, tracks: [{ id: "main", clips: [{ type: "solid", color: "#000000" }] }] };\n',
      "utf8",
    );

    const humanDry = createCapturedRunner(dir, false);
    const humanDryCode = await humanDry.run(["clean", "--root", dir, "--cache", "--dry-run"]);
    assert.equal(humanDryCode, 0, `clean stderr: ${humanDry.stderr}`);
    assert.match(humanDry.stderr, /Dry run — would delete:/);
    assert.match(humanDry.stderr, /TARGET/);

    const humanYes = createCapturedRunner(dir, false);
    const humanYesCode = await humanYes.run(["clean", "--root", dir, "--cache", "--yes"]);
    assert.equal(humanYesCode, 0, `clean --yes stderr: ${humanYes.stderr}`);
    assert.match(humanYes.stderr, /DONE/);
    assert.match(humanYes.stderr, /TARGET\s+FILES\s+BYTES/);

    const machine = createCapturedRunner(dir, false);
    const machineCode = await machine.run(["clean", "--root", dir, "--cache", "--dry-run", "--json"]);
    assert.equal(machineCode, 0);
    assert.equal(machine.stderr, "");
    const envelope = JSON.parse(machine.stdout.trim()) as {
      ok: boolean;
      result: { dryRun: boolean; summary: unknown[] };
    };
    assert.equal(envelope.ok, true);
    assert.equal(envelope.result.dryRun, true);
    assert.ok(Array.isArray(envelope.result.summary));

    const valHuman = createCapturedRunner(dir, false);
    const valHumanCode = await valHuman.run(["validate", "--root", dir]);
    assert.equal(valHumanCode, 0, `validate stderr: ${valHuman.stderr}`);
    assert.match(valHuman.stderr, /Contract/);

    const valJson = createCapturedRunner(dir, false);
    const valJsonCode = await valJson.run(["validate", "--root", dir, "--json"]);
    assert.equal(valJsonCode, 0);
    assert.equal(valJson.stderr, "");
    const valEnv = JSON.parse(valJson.stdout.trim()) as { ok: boolean; command: string };
    assert.equal(valEnv.ok, true);
    assert.equal(valEnv.command, "validate");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("5.4 renderCommand reuses pre-resolved context.targets without calling resolved.selected() again", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-phase5-render-"));
  try {
    const comp = compose(
      { name: "ReuseComp", size: [320, 180], fps: 30, duration: 1 },
      [solid("#000000").for(1)],
    );

    let selectedCalls = 0;
    const mockContext = {
      rootDir: dir,
      configPath: join(dir, "cinecode.config.ts"),
      rawConfig: { width: 320, height: 180, fps: 30 },
      resolution: {
        rootDir: dir,
        mode: "file",
        entry: "main.ts",
        entryPath: join(dir, "main.ts"),
        selection: { kind: "composition", ids: ["ReuseComp"] },
        config: {
          width: 320,
          height: 180,
          fps: 30,
          roots: {
            source: join(dir, "src"),
            media: join(dir, "media"),
            output: join(dir, "output"),
            cache: join(dir, ".cinecode/cache"),
          },
        },
        context: {
          roots: {
            source: join(dir, "src"),
            media: join(dir, "media"),
            output: join(dir, "output"),
            cache: join(dir, ".cinecode/cache"),
          },
        },
        selected: async () => {
          selectedCalls += 1;
          throw new Error("resolved.selected() should not be re-invoked when context.targets is populated");
        },
        targets: async () => [],
      },
      targets: [
        {
          id: "ReuseComp",
          name: "ReuseComp",
          kind: "composition",
          composition: comp,
          width: 320,
          height: 180,
          fps: 30,
          duration: 1,
          outputPath: join(dir, "output/reuse.mp4"),
        },
      ],
    };

    await renderCommand(
      { root: dir, dryRun: true, format: "mp4" },
      mockContext,
    );
    assert.equal(selectedCalls, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("5.4 resolveScaffoldRunner fails offline with CC7004 unless allowNpx is explicitly enabled", () => {
  assert.throws(
    () => resolveScaffoldRunner({ disableLocal: true }),
    (err: { code?: string; fixHint?: string }) =>
      err.code === "CC7004" && typeof err.fixHint === "string" && err.fixHint.includes("--allow-npx"),
  );

  const localRunner = resolveScaffoldRunner();
  assert.equal(localRunner.cmd, process.execPath);
  assert.ok(localRunner.baseArgs[0]?.endsWith("cli.js"));

  const npxRunner = resolveScaffoldRunner({ disableLocal: true, allowNpx: true });
  assert.equal(npxRunner.baseArgs[0], "--yes");
  assert.ok(npxRunner.baseArgs[1]?.startsWith("create-cinecode@"));
});
