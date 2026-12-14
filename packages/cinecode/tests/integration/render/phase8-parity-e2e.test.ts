import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";
import { PDFDocument } from "pdf-lib";
import { parse as parseSvg } from "svg-parser";
import type { Composition } from "../../../dist/esm/core/types/index.js";
import { serializeFrameToSvgAsync, unsupportedSvgClips } from "../../../dist/esm/svg/serializer.js";
import { renderCompositionToHybridPdf } from "../../../dist/esm/pdf/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../../../..");
const cinecodeCli = resolve(repoRoot, "packages/cinecode/dist/esm/cli/main.js");
const createDistScaffold = resolve(repoRoot, "packages/create-cinecode/dist/esm/scaffold.js");
const { runCli } = (await import(
  pathToFileURL(resolve(repoRoot, "packages/cinecode/dist/esm/cli/program.js")).href
)) as {
  runCli: (
    argv?: readonly string[],
    options?: { cwd?: string; stdout?: (chunk: string) => void; stderr?: (chunk: string) => void; stderrIsTTY?: boolean },
  ) => Promise<number>;
};

function parseJsonEnvelope(stdout: string, label: string): Record<string, unknown> {
  const trimmed = stdout.trim();
  assert.ok(trimmed.startsWith("{") && trimmed.endsWith("}"), `${label}: expected single JSON object on stdout, got: ${trimmed}`);
  const parsed = JSON.parse(trimmed) as Record<string, unknown>;
  assert.equal(typeof parsed, "object");
  return parsed;
}

const cinecodePkgDir = resolve(repoRoot, "packages/cinecode");

function linkBuiltCinecode(projDir: string): void {
  const modDir = join(projDir, "node_modules", "cinecode");
  mkdirSync(modDir, { recursive: true });
  const dtsEntry = join(cinecodePkgDir, "dist", "esm", "index.d.ts").replaceAll("\\", "/");
  const jsEntry = pathToFileURL(join(cinecodePkgDir, "dist", "esm", "index.js")).href;
  writeFileSync(
    join(modDir, "package.json"),
    JSON.stringify({ name: "cinecode", type: "module", main: "./index.js", types: "./index.d.ts" }),
    "utf8",
  );
  writeFileSync(join(modDir, "index.js"), `export * from "${jsEntry}";\n`, "utf8");
  writeFileSync(join(modDir, "index.d.ts"), `export * from "${dtsEntry}";\n`, "utf8");
}

function runCliSubprocessJson(cwd: string, args: string[], envExtra: Record<string, string> = {}): Record<string, unknown> {
  const out = execFileSync(process.execPath, [cinecodeCli, ...args, "--root", cwd, "--json"], {
    cwd,
    encoding: "utf8",
    timeout: 120_000,
    env: { ...process.env, ...envExtra },
  });
  return parseJsonEnvelope(out, args.join(" "));
}

async function runCliJson(cwd: string, args: string[]): Promise<Record<string, unknown>> {
  let stdout = "";
  const code = await runCli(["node", "cinecode", ...args, "--root", cwd, "--json"], {
    cwd,
    stderrIsTTY: false,
    stdout: (chunk) => {
      stdout += chunk;
    },
    stderr: () => undefined,
  });
  assert.equal(code, 0, `${args.join(" ")}: expected exit 0, got ${code}; stdout=${stdout}`);
  return parseJsonEnvelope(stdout, args.join(" "));
}

function mixedParityComposition(): Composition {
  return {
    name: "phase8-parity",
    width: 320,
    height: 180,
    fps: 30,
    duration: 1,
    background: "#0f172a",
    audio: { sampleRate: 48000, channels: 2 },
    rootTimeline: {
      tracks: [
        {
          name: "hidden-track",
          kind: "visual",
          visible: false,
          clips: [
            {
              type: "text",
              content: "SHOULD_NOT_APPEAR",
              fontSize: 20,
              fill: "#ff00ff",
              transform: { x: 80, y: 80 },
              start: 0,
              duration: 1,
            },
          ],
        },
        {
          name: "vector-and-mixed",
          kind: "visual",
          clips: [
            {
              type: "shape",
              shapeType: "path",
              d: "M 10 10 L 60 10 L 35 55 Z",
              fill: "#22c55e",
              start: 0,
              duration: 1,
              keyframes: {
                x: [
                  [0, 10],
                  [0.5, 90],
                ],
              },
            },
            {
              type: "group",
              name: "mixed-group",
              start: 0,
              duration: 1,
              transform: { x: 40, y: 20 },
              children: [
                {
                  type: "shape",
                  shapeType: "rectangle",
                  width: 30,
                  height: 30,
                  fill: "#38bdf8",
                  start: 0,
                  duration: 1,
                },
                {
                  type: "particle",
                  name: "spark-burst",
                  params: {
                    emitRate: 40,
                    lifetime: 1,
                    velocity: 20,
                    gravity: 0,
                    sizeStart: 4,
                    sizeEnd: 1,
                    colorStart: "#eab308",
                    colorEnd: "#f97316",
                  },
                  seed: 42,
                  start: 0,
                  duration: 1,
                },
              ],
            },
            {
              type: "text",
              content: "Animated Label",
              fontSize: 18,
              fill: "#f8fafc",
              transform: { x: 160, y: 140 },
              start: 0,
              duration: 1,
            },
          ],
        },
        {
          name: "cam-track",
          kind: "visual",
          clips: [
            {
              type: "camera2d",
              x: 190,
              y: 105,
              zoom: 1,
              start: 0,
              duration: 1,
            },
          ],
        },
      ],
    },
  };
}

test("8.1 SVG & Hybrid PDF evaluate keyframes, visible/solo tracks, d-path geometry, camera2d, and mixed groups", async () => {
  const comp = mixedParityComposition();

  // Nested group non-vector detection recurses cleanly
  const unsupported = unsupportedSvgClips(comp);
  assert.ok(unsupported.some((u) => u.id === "spark-burst" && u.type === "particle"));

  const svgF0 = await serializeFrameToSvgAsync(comp, 0, { optimize: false });
  const svgF15 = await serializeFrameToSvgAsync(comp, 15, { optimize: false });

  // Hidden track omitted; d-path preserved; mixed group particle emitted as embedded raster <image>
  assert.equal(svgF0.svg.includes("SHOULD_NOT_APPEAR"), false);
  assert.ok(svgF0.svg.includes("M 10 10 L 60 10 L 35 55 Z"));
  assert.ok(svgF0.svg.includes("<image href=\"data:image/png;base64,"));
  assert.ok(svgF0.hybridClips.includes("spark-burst"));
  assert.notEqual(svgF0.svg, svgF15.svg, "keyframed x change at frame 15 should produce distinct SVG");
  assert.doesNotThrow(() => parseSvg(svgF0.svg));

  // Solo track isolates exclusively soloed content
  const soloComp: Composition = {
    ...comp,
    rootTimeline: {
      tracks: [
        {
          name: "non-solo",
          kind: "visual",
          clips: [{ type: "text", content: "MUTED_BY_SOLO", fontSize: 14, start: 0, duration: 1 }],
        },
        {
          name: "soloed",
          kind: "visual",
          solo: true,
          clips: [{ type: "text", content: "SOLO_ONLY", fontSize: 16, start: 0, duration: 1 }],
        },
      ],
    },
  };
  const svgSolo = await serializeFrameToSvgAsync(soloComp, 0, { optimize: false });
  assert.equal(svgSolo.svg.includes("MUTED_BY_SOLO"), false);
  assert.ok(svgSolo.svg.includes("SOLO_ONLY"));

  // Hybrid PDF handles multiple frames cleanly, preserves visible/keyframed/d-path vector & mixed group raster layers
  const pdf = await renderCompositionToHybridPdf(comp, { frames: [0, 15], dpi: 96 });
  assert.equal(pdf.pages, 2);
  assert.ok(pdf.vectorLayers >= 4);
  assert.ok(pdf.rasterLayers >= 2);
  const loaded = await PDFDocument.load(pdf.buffer);
  assert.equal(loaded.getPageCount(), 2);

  // Empty 0-clip composition degrades gracefully across SVG and Hybrid PDF without dividing by zero
  const emptyComp: Composition = {
    name: "empty",
    width: 160,
    height: 90,
    fps: 30,
    duration: 1,
    background: "#000000",
    audio: {},
    rootTimeline: { tracks: [] },
  };
  const emptySvg = await serializeFrameToSvgAsync(emptyComp, 0, { optimize: false });
  assert.ok(emptySvg.svg.includes("<svg"));
  const emptyPdf = await renderCompositionToHybridPdf(emptyComp, { frames: [0] });
  assert.equal(emptyPdf.pages, 1);
  assert.equal(emptyPdf.vectorLayers, 0);
  assert.equal(emptyPdf.rasterLayers, 0);
});

test("8.3 Clean-room CLI flow: create -> validate -> inspect -> still -> export (svg/pdf/wav) -> render --deterministic --json", async () => {
  const { scaffoldCommand } = (await import(pathToFileURL(createDistScaffold).href)) as {
    scaffoldCommand: (opts: Record<string, unknown>) => Promise<void>;
  };

  const workDir = mkdtempSync(join(tmpdir(), "cinecode-phase8-e2e-"));
  const projDir = join(workDir, "clean-proj");
  try {
    await scaffoldCommand({
      targetDir: projDir,
      language: "typescript",
      template: "starter",
      fps: 10,
      resolution: "160x90",
      noGit: true,
      force: false,
      dryRun: false,
      verbose: false,
      pm: "pnpm",
      skipInstall: true,
    });
    // Ensure short deterministic 0.3s entry inside clean scaffold for fast E2E still/export/render
    linkBuiltCinecode(projDir);
    mkdirSync(join(projDir, "src"), { recursive: true });
    writeFileSync(
      join(projDir, "main.ts"),
      [
        `import { compose, track, shape, text } from "cinecode";`,
        `export default compose({ name: "clean-demo", size: [160, 90], fps: 10, duration: 0.3, background: "#0f172a" }, [`,
        `  track("main", [`,
        `    shape("path", { d: "M 10 10 L 60 10 L 35 55 Z", fill: "#22c55e" }).for(0.3),`,
        `  ]),`,
        `  track("label", [`,
        `    text("E2E", { fontSize: 18, color: "#ffffff", position: { x: 80, y: 50 } }).for(0.3),`,
        `  ]),`,
        `]);`,
        ``,
      ].join("\n"),
      "utf8",
    );

    const beforeEntries = new Set(readdirSync(projDir));
    const val = runCliSubprocessJson(projDir, ["validate"]);
    assert.equal(val.ok, true);

    const insp = await runCliJson(projDir, ["inspect"]);
    assert.equal(insp.ok, true);

    const stillOut = join(projDir, "output", "still-0.png");
    const stillRes = await runCliJson(projDir, ["still", "--frame", "0", "--out", stillOut]);
    assert.equal(stillRes.ok, true);
    assert.ok(existsSync(stillOut));

    const svgOut = join(projDir, "output", "exports", "frame.svg");
    const svgRes = await runCliJson(projDir, ["export", "--target", "svg", "--pages", "0,1", "--out", svgOut]);
    assert.equal(svgRes.ok, true);
    assert.ok(existsSync(svgOut));
    assert.ok(existsSync(join(projDir, "output", "exports", "frame-page-2.svg")));
    assert.ok(readFileSync(svgOut, "utf8").includes("M 10 10 L 60 10 L 35 55 Z"));

    const pdfOut = join(projDir, "output", "exports", "deck.pdf");
    const pdfRes = await runCliJson(projDir, ["export", "--target", "pdf", "--pages", "0-1", "--out", pdfOut]);
    assert.equal(pdfRes.ok, true);
    assert.ok(existsSync(pdfOut));
    const pdfDoc = await PDFDocument.load(readFileSync(pdfOut));
    assert.equal(pdfDoc.getPageCount(), 2);

    const wavOut = join(projDir, "output", "exports", "mix.wav");
    const wavRes = await runCliJson(projDir, ["export", "--target", "wav", "--out", wavOut]);
    assert.equal(wavRes.ok, true);
    assert.ok(existsSync(wavOut));

    const seqOut = join(projDir, "output", "seq-frames");
    const renderRes = await runCliJson(projDir, [
      "render",
      "--format",
      "png-sequence",
      "--deterministic",
      "--out",
      seqOut,
    ]);
    assert.equal(renderRes.ok, true);
    const pngFrames = readdirSync(seqOut).filter((f) => f.endsWith(".png"));
    assert.equal(pngFrames.length, 3, `expected 3 png-sequence frames in ${seqOut}, got: ${pngFrames.join(", ")}`);
    const afterEntries = readdirSync(projDir);
    const unexpectedTopLevel = afterEntries.filter((e) => !beforeEntries.has(e) && e !== "output" && e !== ".cinecode");
    assert.deepEqual(unexpectedTopLevel, [], `Four-Roots violation: unexpected writes at ${unexpectedTopLevel.join(", ")}`);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});
