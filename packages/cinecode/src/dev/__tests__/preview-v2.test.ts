import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import test from "node:test";
import { compose, solid } from "../../authoring/index.js";
import { compileAir } from "../../ir/compile.js";
import { PreviewEngine } from "../../renderer/preview-engine.js";
import { applyJsonPatch, computeAffectedFrameRanges, invalidateFrameRanges, resolveSafeSourcePath } from "../ir-session.js";
import { parseClientMessage } from "../protocol.js";
import type { ClientSession, PreviewServerContext } from "../server-types.js";
import { processWsMessage } from "../server-ws.js";
import { WebSocketHub, type WsClient } from "../transport.js";

test("RFC 6902 JSON Patch and ir/save path containment", () => {
  const doc = { ir: "1", name: "a", size: "720p", fps: 30, tracks: [{ id: "main", clips: [{ type: "solid", color: "#000", for: 2 }] }] };
  const patched = applyJsonPatch(doc, [
    { op: "replace", path: "/name", value: "b" },
    { op: "replace", path: "/tracks/0/clips/0/color", value: "#fff" },
  ]) as typeof doc;
  assert.equal(patched.name, "b");
  assert.equal(patched.tracks[0]!.clips[0]!.color, "#fff");

  assert.throws(
    () => applyJsonPatch(doc, [{ op: "replace", path: "/__proto__/polluted", value: true }]),
    (e: { code?: string }) => e.code === "CC1014",
  );

  const root = mkdtempSync(join(tmpdir(), "cinecode-ir-save-"));
  try {
    const srcDir = join(root, "src");
    mkdirSync(srcDir, { recursive: true });
    const safe = resolveSafeSourcePath(root, srcDir, "edited.air.json");
    assert.equal(safe, join(srcDir, "edited.air.json"));
    assert.throws(
      () => resolveSafeSourcePath(root, srcDir, "../escape.air.json"),
      (e: { code?: string }) => e.code === "CC1012",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Incremental scrubbing cache invalidates only affected frame ranges", () => {
  const c1 = compileAir(compose({ name: "inc", size: "720p", fps: 30 }, [solid("#000").at(0).for(1), solid("#fff").at(2).for(1)]));
  const c2 = compileAir(compose({ name: "inc", size: "720p", fps: 30 }, [solid("#000").at(0).for(1), solid("#f00").at(2).for(1)]));
  const ranges = computeAffectedFrameRanges(c1, c2);
  assert.notEqual(ranges, "all");

  const session: ClientSession = {
    client: { id: 1, ip: "127.0.0.1", send() {}, sendBinary() {}, close() {} },
    selectedNodeId: "main",
    isRendering: false,
    pendingFrame: null,
    currentFrame: 0,
    generation: 0,
    frameCache: new Map([
      ["main:5:0.5:default", { buffer: Buffer.alloc(10), width: 10, height: 10, frame: 5, scale: 0.5 }],
      ["main:65:0.5:default", { buffer: Buffer.alloc(10), width: 10, height: 10, frame: 65, scale: 0.5 }],
    ]),
    cacheBytes: 20,
  };
  invalidateFrameRanges(session, "main", ranges);
  assert.equal(session.frameCache.has("main:5:0.5:default"), true);
  assert.equal(session.frameCache.has("main:65:0.5:default"), false);
});

test("Editor protocol: ir/get, ir/patch, ir/save, frame/request and preview read-only guard", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-ws-proto-"));
  try {
    mkdirSync(join(dir, "src"), { recursive: true });
    const air = compose({ name: "ws-air", size: { width: 64, height: 64 }, fps: 30 }, [solid("#112233").for(2)]);
    const sent: unknown[] = [];
    const reqFrames: { frame: number; scale?: number }[] = [];
    const client: WsClient = { id: 1, ip: "127.0.0.1", send: (m) => sent.push(m), sendBinary() {}, close() {} };
    const ctx = {
      options: { mode: "dev", rootDir: dir, port: 0, host: "127.0.0.1", configPath: "", config: { sourceDir: "./src", mediaDir: "./media" } as never, project: {} as never },
      writeToken: "test-write-token",
      graph: { nodes: [{ id: "main", kind: "timeline", name: "main", file: join(dir, "main.ts") }], get: () => ({ id: "main" }) } as never,
      sessions: new Map(),
      airDocument: air,
      overrideComposition: compileAir(air),
      send: (_c: WsClient, m: unknown) => sent.push(m),
      reject: (_c: WsClient, code: string, type: string, message: string) => sent.push({ type: "error", code, rejectedType: type, message }),
      requestFrame: (_s: ClientSession, frame: number, scale?: number) => reqFrames.push({ frame, scale }),
      getStatus: () => ({ type: "status", version: 1, ready: true, cachedFrames: 0, scale: 0.5, reducedEffects: true }),
    } as unknown as PreviewServerContext;

    await processWsMessage(ctx, client, { type: "ir/get" });
    assert.equal((sent.at(-1) as { type: string }).type, "ir:state");

    await processWsMessage(ctx, client, { type: "ir/patch", patch: [{ op: "replace", path: "/name", value: "patched" }] });
    assert.equal((sent.at(-1) as { type: string }).type, "ir:patched");
    assert.equal(ctx.airDocument!.name, "patched");
    assert.equal(existsSync(join(dir, "src", "main.air.json")), false);

    // Invalid patch returns structured error with code & fixHint
    await processWsMessage(ctx, client, { type: "ir/patch", patch: [{ op: "replace", path: "/ir", value: "99" }] });
    const errMsg = sent.at(-1) as { type: string; code: string; fixHint?: string };
    assert.equal(errMsg.type, "error");
    assert.equal(errMsg.code, "CC1302");
    assert.ok(errMsg.fixHint);

    await processWsMessage(ctx, client, { type: "ir/save", path: "saved.air.json" });
    assert.equal((sent.at(-1) as { code: string }).code, "CC6001");

    await processWsMessage(ctx, client, { type: "ir/save", path: "saved.air.json", token: "test-write-token" });
    assert.equal((sent.at(-1) as { type: string }).type, "ir:saved");
    assert.equal(JSON.parse(readFileSync(join(dir, "src", "saved.air.json"), "utf8")).name, "patched");

    await processWsMessage(ctx, client, { type: "frame/request", frame: 12, scale: 0.25 });
    assert.deepEqual(reqFrames.at(-1), { frame: 12, scale: 0.25 });

    // Read-only preview mode allows ephemeral playback while rejecting IR writes and mutations
    (ctx.options as { mode?: string }).mode = "preview";
    await processWsMessage(ctx, client, { type: "ir/patch", patch: [] });
    assert.equal((sent.at(-1) as { code: string }).code, "CC1014");
    assert.equal(parseClientMessage({ type: "play" }).ok, true);
    assert.equal(parseClientMessage({ type: "ir/save" }).ok, false);
    assert.equal(parseClientMessage({ type: "clip:update", clipId: "c1" }).ok, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("WebSocketHub rejects non-loopback Origin header and PreviewEngine renders half-res with effects", async () => {
  const hub = new WebSocketHub();
  const socket = new PassThrough();
  const written: string[] = [];
  socket.write = ((chunk: Buffer | string) => {
    written.push(chunk.toString());
    return true;
  }) as typeof socket.write;
  const req = {
    socket: { remoteAddress: "127.0.0.1" },
    headers: { origin: "https://evil.example", "sec-websocket-key": "abc" },
  } as unknown as IncomingMessage;
  assert.throws(() => hub.handleUpgrade(req, socket, Buffer.alloc(0)), /forbidden origin/);
  assert.ok(written.some((w) => w.includes("403 Forbidden")));

  const comp = compileAir(
    compose({ name: "half-fx", size: { width: 128, height: 64 }, fps: 30 }, [
      solid("#ff4020").for(1).effect("bloom", { threshold: 0.5, intensity: 0.4, blurRadius: 8 }),
    ]),
  );
  const preview = new PreviewEngine(comp, { scale: 0.5 });
  const res = await preview.render(0);
  assert.equal(res.canvas.width, 64);
  assert.equal(res.canvas.height, 32);
  preview.dispose();
});
