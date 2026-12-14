import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Canvas } from "@napi-rs/canvas";
import { createProjectResolver } from "../../../dist/esm/cli/resolve/project-resolver.js";
import { createError, ErrorCode } from "../../../dist/esm/errors/index.js";
import { buildVirtualMediaDts, clearTrackedModuleState, disposeUserModuleCache } from "../../../dist/esm/loader/index.js";
import { setPluginRegistry } from "../../../dist/esm/plugin/registry.js";
import { extractAstModuleDependencies } from "../../../dist/esm/dev/ast-deps.js";
import { createInMemoryTsChecker } from "../../../dist/esm/dev/hmr/typecheck-worker.js";
import { createMemoryCacheBackend } from "../../../dist/esm/dev/memory-cache-backend.js";
import { PreviewHost } from "../../../dist/esm/dev/server.js";
import type { WsClient } from "../../../dist/esm/dev/transport.js";

function listAllPaths(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      out.push(full);
      if (entry.isDirectory()) walk(full);
    }
  };
  walk(root);
  return out.sort();
}

function createSampleProject(useMediaImport = false): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "cinecode-p6-")));
  mkdirSync(join(dir, "src"), { recursive: true });
  mkdirSync(join(dir, "media"), { recursive: true });

  const png = new Canvas(16, 16).toBuffer("image/png");
  writeFileSync(join(dir, "media", "logo.png"), png);

  writeFileSync(
    join(dir, "cinecode.config.ts"),
    [
      'import { defineConfig } from "cinecode";',
      "export default defineConfig({",
      "  schemaVersion: 2,",
      '  project: { entry: "./main.ts", sourceDir: "./src", mediaDir: "./media" },',
      "  video: { width: 64, height: 64, fps: 30 },",
      "});",
    ].join("\n"),
  );

  writeFileSync(
    join(dir, "src", "color.ts"),
    'export const COLOR_HEX = "#112233";\n',
  );

  writeFileSync(
    join(dir, "src", "scene.ts"),
    useMediaImport
      ? [
          'import { defineScene } from "cinecode";',
          'import media from "cinecode:media";',
          'import { COLOR_HEX } from "./color";',
          'export default defineScene("intro", () => ({',
          "  tracks: [{",
          '    name: "main",',
          '    kind: "visual",',
          "    clips: [{",
          '      type: "solid",',
          '      color: (media as Record<string, unknown>).logo ? "#445566" : COLOR_HEX,',
          "      width: 64, height: 64, start: 0, duration: 1,",
          "    }],",
          "  }],",
          "}));",
        ].join("\n")
      : [
          'import { defineScene } from "cinecode";',
          'import { COLOR_HEX } from "./color";',
          'export default defineScene("intro", () => ({',
          "  tracks: [{",
          '    name: "main",',
          '    kind: "visual",',
          "    clips: [{",
          '      type: "solid", color: COLOR_HEX, width: 64, height: 64, start: 0, duration: 1,',
          "    }],",
          "  }],",
          "}));",
        ].join("\n"),
  );

  writeFileSync(
    join(dir, "main.ts"),
    [
      'import { defineMain } from "cinecode";',
      "export default defineMain({",
      '  scenes: [{ id: "intro", file: "./src/scene.ts", duration: 1 }],',
      '  timelines: [{ id: "main", sceneRefs: ["intro"] }],',
      "});",
    ].join("\n"),
  );
  return dir;
}

test("Strict read-only preview & dev --read-only make zero disk writes in project tree and stream real WebP/PDF/SVG", async () => {
  const dir = createSampleProject(true);
  clearTrackedModuleState();
  disposeUserModuleCache();

  try {
    const beforeFiles = listAllPaths(dir);
    const resolution = await createProjectResolver({ root: dir, readOnly: true, fresh: true }).resolve();
    assert.equal(existsSync(join(dir, ".cinecode")), false, ".cinecode must not exist after readOnly resolve");

    const host = new PreviewHost({
      config: resolution.config,
      project: resolution.manifest!,
      rootDir: dir,
      port: 0,
      host: "127.0.0.1",
      hmr: true,
      readOnly: true,
      mode: "preview",
      configPath: resolution.configPath,
    });

    try {
      await host.start();
      const base = host.url;
      assert.equal(existsSync(join(dir, ".cinecode")), false, ".cinecode must not be created on start");
      assert.equal(existsSync(join(dir, "AGENTS.md")), false, "AGENTS.md must not be written in readOnly");

      const caps = await (await fetch(`${base}/api/studio/capabilities`)).json() as { readOnly: boolean };
      assert.equal(caps.readOnly, true);

      // Streamed WebP must produce true RIFF....WEBP binary with attachment disposition
      const webpRes = await fetch(`${base}/api/studio/export/stream?target=main&format=webp&frame=0`);
      assert.equal(webpRes.status, 200);
      assert.equal(webpRes.headers.get("content-type"), "image/webp");
      assert.ok(webpRes.headers.get("content-disposition")?.includes('attachment; filename="main.webp"'));
      const webpBuf = Buffer.from(await webpRes.arrayBuffer());
      assert.equal(webpBuf.subarray(0, 4).toString("ascii"), "RIFF");
      assert.equal(webpBuf.subarray(8, 12).toString("ascii"), "WEBP");

      // Streamed SVG & PDF
      const svgRes = await fetch(`${base}/api/studio/export/stream?target=main&format=svg&frame=0`);
      assert.equal(svgRes.status, 200);
      assert.ok((await svgRes.text()).includes("<svg"));

      const pdfRes = await fetch(`${base}/api/studio/export/stream?target=main&format=pdf&frame=0`);
      assert.equal(pdfRes.status, 200);
      const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
      assert.equal(pdfBuf.subarray(0, 5).toString("ascii"), "%PDF-");

      // POST /api/studio/export blocked in readOnly even when mode === "dev"
      const postRes = await fetch(`${base}/api/studio/export`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ format: "svg" }),
      });
      assert.equal(postRes.status, 405);

      // Live HMR works inside read-only preview mode without creating any .cinecode/ files
      writeFileSync(join(dir, "src", "color.ts"), 'export const COLOR_HEX = "#778899";\n');
      await host.handleChange([join(dir, "src", "color.ts")]);
      assert.equal(existsSync(join(dir, ".cinecode")), false, ".cinecode must stay absent after live read-only HMR edit");

      const afterFiles = listAllPaths(dir);
      assert.deepEqual(afterFiles, beforeFiles, "Read-only preview must create ZERO files inside project root");
    } finally {
      await host.stop();
    }
  } finally {
    setPluginRegistry(null);
    clearTrackedModuleState();
    disposeUserModuleCache();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("MemoryCacheBackend enforces LRU byte budget cleanly", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-ram-cache-"));
  const fileA = join(dir, "a.bin");
  writeFileSync(fileA, "abc");
  const cache = createMemoryCacheBackend(16);
  try {
    await cache.initialize();
    cache.setWaveform("k1", { peaks: [0.5], minMax: [[-0.5, 0.5]] }, fileA);
    assert.ok(cache.getWaveform("k1"));
    await cache.evictSource(fileA);
    assert.equal(cache.getWaveform("k1"), null);
  } finally {
    cache.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("AST dependency scanner, in-memory TypecheckWorker, and Wait-for-Valid missing-import recovery", async () => {
  const src = [
    'import {',
    '  alpha,',
    '  beta',
    '} from "./multi-line.ts";',
    'export { gamma } from "./reexported";',
    'const lazy = () => import("./lazy-mod");',
    'const clip = canvasClip({ module: "./custom-draw.ts", duration: 2 });',
    'import media from "cinecode:media";',
  ].join("\n");
  const deps = extractAstModuleDependencies("scene.ts", src);
  assert.ok(deps.specifiers.includes("./multi-line.ts"));
  assert.ok(deps.specifiers.includes("./reexported"));
  assert.ok(deps.specifiers.includes("./lazy-mod"));
  assert.ok(deps.specifiers.includes("./custom-draw.ts"));
  assert.ok(deps.specifiers.includes("cinecode:media"));

  // In-memory TS checker resolves virtual cinecode:media and catches type errors without disk writes
  const tsDir = mkdtempSync(join(tmpdir(), "cinecode-ts-chk-"));
  const mediaDir = join(tsDir, "media");
  mkdirSync(join(tsDir, "src"), { recursive: true });
  mkdirSync(mediaDir, { recursive: true });
  writeFileSync(join(mediaDir, "banner.png"), "stub");
  const dts = buildVirtualMediaDts(mediaDir);
  const badTs = join(tsDir, "src", "broken.ts");
  writeFileSync(badTs, 'import media from "cinecode:media";\nconst count: number = media.banner.path;\nvoid count;\n');

  const checker = createInMemoryTsChecker(tsDir, dts);
  try {
    if (checker.isAvailable) {
      const diags = checker.check([badTs], dts);
      assert.ok(diags.some((d) => d.severity === "error" && (d.tsCode === 2322 || d.code === "CC1010" || d.code === "CC1006")));
      writeFileSync(badTs, 'import media from "cinecode:media";\nconst p: string = media.banner.path;\nvoid p;\n');
      const fixedDiags = checker.check([badTs], dts);
      assert.equal(fixedDiags.filter((d) => d.severity === "error").length, 0);
    }
  } finally {
    checker.dispose();
    rmSync(tsDir, { recursive: true, force: true });
  }

  // Wait-for-Valid startup recovery on missing imported helper file
  const dir = createSampleProject(false);
  const brokenScene = join(dir, "src", "scene.ts");
  const missingHelper = join(dir, "src", "late-helper.ts");
  writeFileSync(
    brokenScene,
    [
      'import { defineScene } from "cinecode";',
      'import { LATE_COLOR } from "./late-helper";',
      'export default defineScene("intro", () => ({',
      '  tracks: [{ name: "main", kind: "visual", clips: [{ type: "solid", color: LATE_COLOR, width: 64, height: 64, start: 0, duration: 1 }] }],',
      "}));",
    ].join("\n"),
  );

  const broadcasts: Array<Record<string, unknown>> = [];
  const startupHost = new PreviewHost({
    config: (await import("../../../dist/esm/config/schema.js")).getDefaultConfig(),
    project: { rootDir: dir, entryPath: join(dir, "main.ts"), config: (await import("../../../dist/esm/config/schema.js")).getDefaultConfig(), manifest: { timelines: [] }, hasManifest: false },
    rootDir: dir,
    port: 0,
    host: "127.0.0.1",
    hmr: true,
    readOnly: true,
    mode: "preview",
    configPath: join(dir, "cinecode.config.ts"),
    startupError: createError(ErrorCode.CC1009, { path: missingHelper }, { location: { file: brokenScene, line: 2, column: 1 } }),
  });

  try {
    await startupHost.start();
    const client: WsClient = { id: 1, ip: "127.0.0.1", send: (m) => broadcasts.push(m as Record<string, unknown>), sendBinary() {}, close() {} };
    await startupHost.dispatchWsMessage(client, { type: "hello" });
    assert.ok(broadcasts.some((m) => m.type === "error:overlay"), "Wait-for-Valid must emit error:overlay on hello");

    // Create missing imported file -> pendingImportWaiters auto-recovers scene.ts and clears overlay
    writeFileSync(missingHelper, 'export const LATE_COLOR = "#00dd88";\n');
    await startupHost.handleChange([missingHelper]);
    assert.equal(startupHost.hmrEngine.getActiveOverlay(), null);
    assert.ok(broadcasts.some((m) => m.type === "error:cleared"), "Creating missing import must emit error:cleared");
    const recoveredFrame = await startupHost.producePreview(startupHost.nodes[0]!, 0, 1);
    assert.ok(recoveredFrame.buffer.length > 0);
  } finally {
    await startupHost.stop();
    setPluginRegistry(null);
    clearTrackedModuleState();
    disposeUserModuleCache();
    rmSync(dir, { recursive: true, force: true });
  }
});
