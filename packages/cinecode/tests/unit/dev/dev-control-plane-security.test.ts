import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import test from "node:test";
import { compose, solid } from "../../../dist/esm/authoring/index.js";
import { runPreviewHost } from "../../../dist/esm/cli/pipeline/preview-host.js";
import { createProjectResolver } from "../../../dist/esm/cli/resolve/project-resolver.js";
import { compileAir } from "../../../dist/esm/ir/compile.js";
import { clearTrackedModuleState, disposeUserModuleCache } from "../../../dist/esm/loader/index.js";
import { setPluginRegistry } from "../../../dist/esm/plugin/registry.js";
import { toErrorOverlay } from "../../../dist/esm/dev/hmr/overlay.js";
import { computeAffectedFrameRanges } from "../../../dist/esm/dev/ir-session.js";
import { isAllowedRequestOrigin, isValidServerHostHeader } from "../../../dist/esm/dev/origin-security.js";
import { PreviewHost } from "../../../dist/esm/dev/server.js";
import { createTerminalUi } from "../../../dist/esm/dev/terminal-ui.js";
import { WebSocketHub, type WsClient } from "../../../dist/esm/dev/transport.js";
import { ProjectWatcher } from "../../../dist/esm/dev/watcher.js";

function createMinimalProject(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "cinecode-p6-sec-")));
  mkdirSync(join(dir, "src"), { recursive: true });
  mkdirSync(join(dir, "media"), { recursive: true });
  writeFileSync(
    join(dir, "cinecode.config.ts"),
    [
      'import { defineConfig } from "cinecode";',
      "export default defineConfig({",
      "  schemaVersion: 2,",
      '  project: { entry: "./main.ts", sourceDir: "./src", mediaDir: "./media" },',
      "  video: { width: 32, height: 32, fps: 30 },",
      "});",
    ].join("\n"),
  );
  writeFileSync(
    join(dir, "src", "scene.ts"),
    [
      'import { defineScene } from "cinecode";',
      'export default defineScene("intro", () => ({',
      '  tracks: [{ name: "main", kind: "visual", clips: [{ type: "solid", color: "#224466", width: 32, height: 32, start: 0, duration: 1 }] }],',
      "}));",
    ].join("\n"),
  );
  writeFileSync(
    join(dir, "main.ts"),
    [
      'import { defineMain } from "cinecode";',
      'export default defineMain({ scenes: [{ id: "intro", file: "./src/scene.ts", duration: 1 }], timelines: [{ id: "main", sceneRefs: ["intro"] }] });',
    ].join("\n"),
  );
  return dir;
}

test("serverSeq isolation, non-empty /preview/:id, IR multi-track diff, watcher polling, CSWH, TerminalUi & SIGINT", async () => {
  // 1. IR multi-track + postProcessing + timecode diff
  const c1 = compileAir(compose({ name: "diff", size: "720p", fps: 30 }, [solid("#000").at("1s").for("30f")]));
  const c2 = compileAir(compose({ name: "diff", size: "720p", fps: 30 }, [solid("#f00").at("1s").for("30f")]));
  const ranges = computeAffectedFrameRanges(c1, c2);
  assert.notEqual(ranges, "all");
  assert.deepEqual(ranges[0], [30, 60]);
  const c3 = { ...c2, skybox: { type: "color", color: "#111111" } } as never;
  assert.equal(computeAffectedFrameRanges(c1, c3), "all");

  // 2. CSWH strict Origin/Host checks
  assert.equal(isValidServerHostHeader("127.0.0.1:3000", { boundHost: "127.0.0.1", boundPort: 3000 }), true);
  assert.equal(isValidServerHostHeader("evil.com:3000", { boundHost: "127.0.0.1", boundPort: 3000 }), false);
  assert.equal(isAllowedRequestOrigin("http://localhost:3000", "127.0.0.1:3000", { boundHost: "127.0.0.1", boundPort: 3000 }), true);
  assert.equal(isAllowedRequestOrigin("http://evil.localhost:9999", "127.0.0.1:3000", { boundHost: "127.0.0.1", boundPort: 3000 }), false);
  assert.equal(isAllowedRequestOrigin("http://127.0.0.1:9999", "127.0.0.1:3000", { boundHost: "127.0.0.1", boundPort: 3000 }), false);
  assert.equal(isAllowedRequestOrigin("http://localhost@evil.com:3000", "127.0.0.1:3000", { boundHost: "127.0.0.1", boundPort: 3000 }), false);

  const hub = new WebSocketHub();
  hub.setSecurityPolicy({ boundHost: "127.0.0.1", boundPort: 3000 });
  const sock = new PassThrough();
  const reqBadPort = { socket: { remoteAddress: "127.0.0.1" }, headers: { host: "127.0.0.1:3000", origin: "http://localhost:9999", "sec-websocket-key": "abc" } } as unknown as IncomingMessage;
  assert.throws(() => hub.handleUpgrade(reqBadPort, sock, Buffer.alloc(0)), /forbidden origin/);

  // 3. serverSeq does not corrupt client requestSeq (1:1 Final never silently dropped)
  const dir = createMinimalProject();
  const comp = compileAir(compose({ name: "seq", size: { width: 32, height: 32 }, fps: 30 }, [solid("#228844").for(1)]));
  const { getDefaultConfig } = await import("../../../dist/esm/config/schema.js");
  const host = new PreviewHost({
    config: getDefaultConfig(),
    project: { rootDir: dir, entryPath: join(dir, "main.ts"), config: getDefaultConfig(), manifest: { timelines: [{ id: "main", name: "main", file: join(dir, "main.ts") }] }, hasManifest: true },
    rootDir: dir,
    port: 0,
    host: "::1",
    hmr: false,
    readOnly: true,
    overrideComposition: comp,
    configPath: "",
  });

  try {
    await host.start();
    assert.ok(host.url.startsWith("http://[::1]:"), `Expected bracketed IPv6 URL, got ${host.url}`);

    const sent: Array<Record<string, unknown>> = [];
    const client: WsClient = { id: 1, ip: "127.0.0.1", send: (m) => sent.push(m as Record<string, unknown>), sendBinary() {}, close() {} };
    await host.dispatchWsMessage(client, { type: "hello" });
    await host.dispatchWsMessage(client, { type: "frame/request", frame: 0, pass: "draft", requestSeq: 5 });
    await host.dispatchWsMessage(client, { type: "seek", frame: 1 });
    await new Promise((r) => setTimeout(r, 80));
    await host.dispatchWsMessage(client, { type: "frame/request", frame: 1, scale: 1, pass: "final", requestSeq: 6 });
    await new Promise((r) => setTimeout(r, 120));

    const finalFrame = sent.filter((m) => m.type === "frame" && m.requestSeq === 6).at(-1);
    assert.ok(finalFrame, "Client frame requestSeq: 6 must not be dropped by server-initiated updates");
    assert.equal(typeof finalFrame.serverSeq, "number");

    const previewRes = await fetch(`${host.url}/preview/main?frame=0&scale=0.5`);
    assert.equal(previewRes.status, 200);
    assert.ok((await previewRes.arrayBuffer()).byteLength > 0);
  } finally {
    await host.stop();
    rmSync(dir, { recursive: true, force: true });
  }

  // 4. Watcher polling fallback + TerminalUi formatting
  const pDir = mkdtempSync(join(tmpdir(), "cinecode-poll-"));
  mkdirSync(join(pDir, "src"), { recursive: true });
  let fallbackNotice = "";
  const watcher = new ProjectWatcher({
    rootDir: pDir,
    sourceDir: "./src",
    onChange: () => {},
    onFallback: (reason) => { fallbackNotice = reason; },
    forcePolling: true,
  });
  watcher.start();
  assert.equal(watcher.isPollingFallback(), true);
  assert.ok(fallbackNotice.includes("polling"));
  watcher.close();
  rmSync(pDir, { recursive: true, force: true });

  const lines: string[] = [];
  const ui = createTerminalUi({ mode: "preview", readOnly: true, noColor: true, writeLine: (l) => lines.push(l) });
  ui.printBanner({ url: "http://127.0.0.1:3000", host: "127.0.0.1", port: 3000, allowNetwork: false, targetSummary: "main", readyMs: 12, memoryBudgetMb: 512 });
  ui.logOverlay(toErrorOverlay(new Error("boom"), "src/scene.ts", "hmr", true));
  const combined = lines.join("\n");
  assert.ok(combined.includes("preview-hmr (read-only)"));
  assert.ok(combined.includes("0 bytes written"));
  assert.ok(combined.includes("[error]"));

  // 5. SIGINT cleans up and resolves cleanly without throwing CancellationSignal (exit code 0)
  const sigDir = createMinimalProject();
  try {
    const res = await createProjectResolver({ root: sigDir, readOnly: true, fresh: true }).resolve();
    const runPromise = runPreviewHost(
      { root: sigDir, port: 0, host: "127.0.0.1", noHmr: true, readOnly: true, quiet: true },
      "preview",
      { resolution: res },
    );
    await new Promise((r) => setTimeout(r, 80));
    process.emit("SIGINT", "SIGINT");
    await runPromise;
  } finally {
    setPluginRegistry(null);
    clearTrackedModuleState();
    disposeUserModuleCache();
    rmSync(sigDir, { recursive: true, force: true });
  }
});
