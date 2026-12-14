import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Canvas } from "@napi-rs/canvas";
import { createProjectResolver } from "../../../dist/esm/cli/resolve/project-resolver.js";
import { clearTrackedModuleState, disposeUserModuleCache } from "../../../dist/esm/loader/index.js";
import { setPluginRegistry } from "../../../dist/esm/plugin/registry.js";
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

function createProject(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "cinecode-ro-dev-")));
  mkdirSync(join(dir, "src"), { recursive: true });
  mkdirSync(join(dir, "media"), { recursive: true });
  writeFileSync(join(dir, "media", "logo.png"), new Canvas(16, 16).toBuffer("image/png"));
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
  writeFileSync(join(dir, "src", "color.ts"), 'export const COLOR_HEX = "#112233";\n');
  writeFileSync(
    join(dir, "src", "scene.ts"),
    [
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

test("dev server, HMR reload and streamed export write zero bytes into the project tree", async () => {
  const dir = createProject();
  clearTrackedModuleState();
  disposeUserModuleCache();
  const before = listAllPaths(dir);
  const resolution = await createProjectResolver({ root: dir, readOnly: true, fresh: true }).resolve();
  assert.equal(existsSync(join(dir, ".cinecode")), false, "readOnly resolve must not create .cinecode");

  const host = new PreviewHost({
    config: resolution.config,
    project: resolution.manifest!,
    rootDir: dir,
    port: 0,
    host: "127.0.0.1",
    hmr: true,
    mode: "dev",
    configPath: resolution.configPath,
  });

  try {
    await host.start();
    const sent: Record<string, unknown>[] = [];
    const client: WsClient = { id: 3, ip: "127.0.0.1", send: (m) => sent.push(m as Record<string, unknown>), sendBinary() {}, close() {} };
    await host.dispatchWsMessage(client, { type: "hello" });
    await host.dispatchWsMessage(client, { type: "frame/request", frame: 1 });
    await host.dispatchWsMessage(client, { type: "seek", frame: 2 });

    const svgRes = await fetch(`${host.url}/api/studio/export/stream?target=main&format=svg&frame=0`);
    assert.equal(svgRes.status, 200);
    const pngRes = await fetch(`${host.url}/preview/main?frame=1&scale=0.5`);
    assert.equal(pngRes.status, 200);

    writeFileSync(join(dir, "src", "color.ts"), 'export const COLOR_HEX = "#445566";\n');
    const afterEdit = listAllPaths(dir);
    await host.handleChange([join(dir, "src", "color.ts")]);
    assert.deepEqual(listAllPaths(dir), afterEdit, "HMR reload must create no files");
    assert.ok(sent.some((m) => m.type === "hmr:rebuilding"), "rebuild frame must be broadcast");

    assert.equal(existsSync(join(dir, ".cinecode")), false, ".cinecode must stay absent");
    assert.equal(existsSync(join(dir, "output")), false, "output/ must stay absent");
    const after = listAllPaths(dir);
    const created = after.filter((p) => !before.includes(p) && !p.endsWith("color.ts"));
    assert.deepEqual(created, [], "dev server must create zero files");
  } finally {
    await host.stop();
    setPluginRegistry(null);
    clearTrackedModuleState();
    disposeUserModuleCache();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("--file composition renders inside the isolated HMR worker", async () => {
  const dir = createProject();
  clearTrackedModuleState();
  disposeUserModuleCache();
  try {
    const file = join(dir, "src", "cine.ts");
    writeFileSync(
      file,
      [
        "export default {",
        '  name: "file-main",',
        "  width: 64,",
        "  height: 64,",
        "  fps: 30,",
        "  duration: 1,",
        '  rootTimeline: { tracks: [{ name: "main", kind: "visual", clips: [{ type: "solid", color: "#112233", width: 64, height: 64, start: 0, duration: 1 }] }] },',
        "};",
      ].join("\n"),
    );
    const resolution = await createProjectResolver({ root: dir, file, readOnly: true, fresh: true }).resolve();
    const comp = resolution.compositions[0];
    assert.ok(comp, "file mode must resolve one composition");
    const project = resolution.manifest ?? {
      rootDir: dir,
      entryPath: file,
      config: resolution.config,
      manifest: { timelines: [{ id: comp.name, name: comp.name, file }] },
      hasManifest: false,
    };
    const host = new PreviewHost({
      config: resolution.config,
      project,
      rootDir: dir,
      port: 0,
      host: "127.0.0.1",
      hmr: true,
      mode: "dev",
      configPath: "",
      overrideComposition: comp,
    });
    try {
      await host.start();
      assert.equal(host.hmrEngine.hasWorker(), true, "file mode must run in the HMR worker");
      const node = host.nodes[0];
      assert.ok(node);
      const frame = await host.producePreview(node, 0, 1);
      assert.ok(frame.buffer.length > 0);
      assert.equal(existsSync(join(dir, ".cinecode")), false);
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
