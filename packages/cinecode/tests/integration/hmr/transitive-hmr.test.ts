import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Canvas, loadImage } from "@napi-rs/canvas";
import { createProjectResolver } from "../../../dist/esm/cli/resolve/project-resolver.js";
import { clearTrackedModuleState, disposeUserModuleCache } from "../../../dist/esm/loader/index.js";
import { setPluginRegistry } from "../../../dist/esm/plugin/registry.js";
import { PreviewHost } from "../../../dist/esm/dev/server.js";
import type { HmrRecycleInfo } from "../../../dist/esm/dev/types.js";
import type { WsClient } from "../../../dist/esm/dev/transport.js";

async function readPixelRgb(pngBuffer: Buffer, x = 0, y = 0): Promise<readonly [number, number, number]> {
  const img = await loadImage(pngBuffer);
  const canvas = new Canvas(img.width, img.height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(x, y, 1, 1).data;
  return [data[0]!, data[1]!, data[2]!];
}

function createHmrProjectFixture(): {
  dir: string;
  palettePath: string;
  fxPath: string;
  configPath: string;
  mediaPath: string;
} {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "cinecode-hmr-t1-")));
  mkdirSync(join(dir, "src", "plugins"), { recursive: true });
  mkdirSync(join(dir, "media"), { recursive: true });

  const configPath = join(dir, "cinecode.config.ts");
  writeFileSync(
    configPath,
    [
      'import { defineConfig } from "cinecode";',
      "export default defineConfig({",
      "  schemaVersion: 2,",
      '  project: { entry: "./main.ts", sourceDir: "./src", mediaDir: "./media" },',
      "  video: { width: 64, height: 64, fps: 30 },",
      "});",
    ].join("\n"),
  );

  const palettePath = join(dir, "src", "palette.ts");
  writeFileSync(palettePath, 'export const BG_COLOR = "#cc1122";\n');

  const fxPath = join(dir, "src", "plugins", "fx.ts");
  writeFileSync(
    fxPath,
    [
      "export default {",
      '  manifest: { name: "local-fx", version: "1.0.0", kind: "effect" },',
      "  effects: [{",
      '    name: "tintOverlay",',
      "    apply: (input: { ctx: { fillStyle: string; fillRect: (x: number, y: number, w: number, h: number) => void }; width: number; height: number }) => {",
      "      void input;",
      "    },",
      "  }],",
      "};",
    ].join("\n"),
  );

  writeFileSync(
    join(dir, "src", "scene.ts"),
    [
      'import { defineScene } from "cinecode";',
      'import { BG_COLOR } from "./palette";',
      'export default defineScene("intro", () => ({',
      "  tracks: [{",
      '    name: "main",',
      '    kind: "visual",',
      "    clips: [{",
      '      type: "solid",',
      "      color: BG_COLOR,",
      "      width: 64,",
      "      height: 64,",
      "      start: 0,",
      "      duration: 1,",
      '      effects: [{ name: "tintOverlay" }],',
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

  const mediaPath = join(dir, "media", "badge.png");
  writeFileSync(mediaPath, "png-placeholder");

  return { dir, palettePath, fxPath, configPath, mediaPath };
}

test("Transitive ESM HMR reloads depth-2 modules, plugins, media & recovers from errors", async () => {
  const { dir, palettePath, fxPath, configPath, mediaPath } = createHmrProjectFixture();
  const broadcasts: Array<Record<string, unknown>> = [];
  const client: WsClient = {
    id: 1,
    ip: "127.0.0.1",
    send: (msg) => broadcasts.push(msg as Record<string, unknown>),
    sendBinary: () => {},
    close: () => {},
  };

  clearTrackedModuleState();
  disposeUserModuleCache();

  const resolution = await createProjectResolver({ root: dir, config: configPath, fresh: true, readOnly: true }).resolve();
  const server = new PreviewHost({
    config: resolution.config,
    project: resolution.manifest!,
    rootDir: dir,
    port: 0,
    host: "127.0.0.1",
    hmr: true,
    configPath,
    mode: "dev",
  });

  try {
    await server.start();
    await server.dispatchWsMessage(client, { type: "hello" });

    const targetNode = server.nodes.find((n) => n.id === "main") ?? server.nodes[0]!;
    const frame0 = await server.producePreview(targetNode, 0, 1);
    const rgb0 = await readPixelRgb(frame0.buffer, 0, 0);
    assert.deepEqual(rgb0, [204, 17, 34]);

    // 1. Mutate depth-2 helper src/palette.ts (main.ts untouched)
    writeFileSync(palettePath, 'export const BG_COLOR = "#11aa44";\n');
    await server.handleChange([palettePath]);
    const frame1 = await server.producePreview(server.nodes.find((n) => n.id === "main")!, 0, 1);
    assert.deepEqual(await readPixelRgb(frame1.buffer, 0, 0), [17, 170, 68]);

    // 2. Mutate src/plugins/fx.ts (paints right half of canvas while left half retains palette color)
    writeFileSync(
      fxPath,
      [
        "export default {",
        '  manifest: { name: "local-fx", version: "1.0.0", kind: "effect" },',
        "  effects: [{",
        '    name: "tintOverlay",',
        "    apply: (input: { ctx: { fillStyle: string; fillRect: (x: number, y: number, w: number, h: number) => void }; width: number; height: number }) => {",
        '      input.ctx.fillStyle = "#2244ee";',
        "      input.ctx.fillRect(32, 0, 32, input.height);",
        "    },",
        "  }],",
        "};",
      ].join("\n"),
    );
    await server.handleChange([fxPath]);
    assert.ok(broadcasts.some((m) => m.type === "plugin:reloaded" && m.pluginId === "local-fx"));
    const frame2 = await server.producePreview(server.nodes.find((n) => n.id === "main")!, 0, 1);
    assert.deepEqual(await readPixelRgb(frame2.buffer, 0, 0), [17, 170, 68]);
    assert.deepEqual(await readPixelRgb(frame2.buffer, 40, 0), [34, 68, 238]);

    // 3. Syntax error in depth-2 helper keeps lastGoodSnapshot and emits error:overlay
    writeFileSync(palettePath, "export const BG_COLOR = ;;;\n");
    await server.handleChange([palettePath]);
    const overlay = broadcasts.find((m) => m.type === "error:overlay");
    assert.ok(overlay, "Expected structured error:overlay telemetry");
    assert.ok(typeof overlay.code === "string");
    assert.ok(typeof overlay.fixHint === "string");
    assert.ok(String(overlay.file ?? "").toLowerCase().includes("palette.ts") || String(overlay.message).includes("palette"));
    const frameDuringError = await server.producePreview(server.nodes.find((n) => n.id === "main")!, 0, 1);
    assert.deepEqual(await readPixelRgb(frameDuringError.buffer, 0, 0), [17, 170, 68]);
    assert.deepEqual(await readPixelRgb(frameDuringError.buffer, 40, 0), [34, 68, 238]);

    // 4. Recover on valid save -> emits error:cleared
    writeFileSync(palettePath, 'export const BG_COLOR = "#eedd11";\n');
    await server.handleChange([palettePath]);
    assert.ok(broadcasts.some((m) => m.type === "error:cleared"));
    const frameRecovered = await server.producePreview(server.nodes.find((n) => n.id === "main")!, 0, 1);
    assert.deepEqual(await readPixelRgb(frameRecovered.buffer, 0, 0), [238, 221, 17]);
    assert.deepEqual(await readPixelRgb(frameRecovered.buffer, 40, 0), [34, 68, 238]);

    // 5. Media change triggers cinecode:media d.ts sync without breaking server
    writeFileSync(mediaPath, "updated-png-placeholder");
    await server.handleChange([mediaPath]);
    assert.equal(server.hmrEngine.getActiveOverlay(), null);
  } finally {
    await server.stop();
    setPluginRegistry(null);
    clearTrackedModuleState();
    disposeUserModuleCache();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Bounded HMR memory guard recycles caches without dropping connected sessions", async () => {
  const { dir, palettePath, configPath } = createHmrProjectFixture();
  const broadcasts: Array<Record<string, unknown>> = [];
  const recycles: HmrRecycleInfo[] = [];
  const client: WsClient = {
    id: 7,
    ip: "127.0.0.1",
    send: (msg) => broadcasts.push(msg as Record<string, unknown>),
    sendBinary: () => {},
    close: () => {},
  };

  clearTrackedModuleState();
  disposeUserModuleCache();

  const resolution = await createProjectResolver({ root: dir, config: configPath, fresh: true, readOnly: true }).resolve();
  const server = new PreviewHost({
    config: resolution.config,
    project: resolution.manifest!,
    rootDir: dir,
    port: 0,
    host: "127.0.0.1",
    hmr: true,
    configPath,
    mode: "dev",
    maxHmrRevisions: 5,
    memoryBudgetMb: 4096,
    onHmrRecycle: (info) => recycles.push(info),
  });

  try {
    await server.start();
    await server.dispatchWsMessage(client, { type: "hello" });
    await server.dispatchWsMessage(client, { type: "camera:zoom", zoom: 1.75 });
    await server.dispatchWsMessage(client, { type: "frame/request", frame: 4 });

    for (let i = 1; i <= 6; i += 1) {
      const hex = `#0${i}2233`;
      writeFileSync(palettePath, `export const BG_COLOR = "${hex}";\n`);
      await server.handleChange([palettePath]);
    }

    assert.equal(recycles.length, 1);
    assert.equal(recycles[0]!.swapCount, 5);
    assert.equal(recycles[0]!.maxHmrRevisions, 5);
    assert.equal(server.hmrEngine.getRecycleCount(), 1);
    assert.ok(broadcasts.some((m) => m.type === "hmr:recycled" && m.swapCount === 5));

    const session = server.sessions.get(7);
    assert.ok(session, "Active WS session must remain connected");
    assert.equal(session.currentFrame, 4);
    assert.equal(session.camera?.zoom, 1.75);
    assert.equal(session.selectedNodeId, "intro");
  } finally {
    await server.stop();
    setPluginRegistry(null);
    clearTrackedModuleState();
    disposeUserModuleCache();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Config hot-reload and cinecode:media virtual cache invalidation keep WS clients intact", async () => {
  const { dir, configPath } = createHmrProjectFixture();
  const broadcasts: Array<Record<string, unknown>> = [];
  const client: WsClient = {
    id: 9,
    ip: "127.0.0.1",
    send: (msg) => broadcasts.push(msg as Record<string, unknown>),
    sendBinary: () => {},
    close: () => {},
  };

  writeFileSync(
    join(dir, "src", "scene.ts"),
    [
      'import { defineScene } from "cinecode";',
      'import media from "cinecode:media";',
      'export default defineScene("intro", () => ({',
      "  tracks: [{",
      '    name: "main",',
      '    kind: "visual",',
      "    clips: [{",
      '      type: "solid",',
      '      color: (media as Record<string, unknown>).freshGreen ? "#00cc55" : "#333333",',
      "      width: 64,",
      "      height: 64,",
      "      start: 0,",
      "      duration: 1,",
      "    }],",
      "  }],",
      "}));",
    ].join("\n"),
  );

  clearTrackedModuleState();
  disposeUserModuleCache();

  const resolution = await createProjectResolver({ root: dir, config: configPath, fresh: true, readOnly: true }).resolve();
  const server = new PreviewHost({
    config: resolution.config,
    project: resolution.manifest!,
    rootDir: dir,
    port: 0,
    host: "127.0.0.1",
    hmr: true,
    configPath,
    mode: "dev",
  });

  try {
    await server.start();
    await server.dispatchWsMessage(client, { type: "hello" });

    const before = await server.producePreview(server.nodes.find((n) => n.id === "main")!, 0, 1);
    assert.deepEqual(await readPixelRgb(before.buffer, 0, 0), [51, 51, 51]);

    // 1. Add media/fresh-green.png -> invalidates the virtual cinecode:media module with zero disk writes
    const newMedia = join(dir, "media", "fresh-green.png");
    writeFileSync(newMedia, "png-placeholder");
    await server.handleChange([newMedia]);
    assert.equal(existsSync(join(dir, ".cinecode", "types", "media.d.ts")), false, "dev must not write media.d.ts");

    const afterMedia = await server.producePreview(server.nodes.find((n) => n.id === "main")!, 0, 1);
    assert.deepEqual(await readPixelRgb(afterMedia.buffer, 0, 0), [0, 204, 85]);

    // 2. Edit cinecode.config.ts dimensions -> updates frame size while preserving WS session
    writeFileSync(
      configPath,
      [
        'import { defineConfig } from "cinecode";',
        "export default defineConfig({",
        "  schemaVersion: 2,",
        '  project: { entry: "./main.ts", sourceDir: "./src", mediaDir: "./media" },',
        "  video: { width: 96, height: 80, fps: 30 },",
        "});",
      ].join("\n"),
    );
    await server.handleChange([configPath]);
    assert.ok(server.sessions.has(9));
    const afterConfig = await server.producePreview(server.nodes.find((n) => n.id === "main")!, 0, 1);
    assert.equal(afterConfig.width, 96);
    assert.equal(afterConfig.height, 80);
  } finally {
    await server.stop();
    setPluginRegistry(null);
    clearTrackedModuleState();
    disposeUserModuleCache();
    rmSync(dir, { recursive: true, force: true });
  }
});
