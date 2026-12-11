import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import test from "node:test";
import { getDefaultConfig } from "../../config/schema.js";
import type { Composition } from "../../core/types/index.js";
import type { ManifestProject } from "../../manifest/index.js";
import { PreviewHost } from "../server.js";
import {
  decodeFrameBinary,
  encodeFrameBinary,
  FRAME_FORMAT_JPEG,
  FRAME_FORMAT_PNG,
  FRAME_FORMAT_WEBP,
  FRAME_PASS_DRAFT,
  FRAME_PASS_FINAL,
  parseClientMessage,
  validateServerMessage,
} from "../protocol.js";
import type { WsClient } from "../transport.js";

function makeReqRes(method: string, url: string, body?: string) {
  const req = Readable.from(body ? [Buffer.from(body)] : []) as unknown as IncomingMessage;
  (req as { method: string }).method = method;
  (req as { url: string }).url = url;
  (req as { headers: Record<string, string> }).headers = { host: "127.0.0.1" };
  let status = 200;
  const headers: Record<string, string> = {};
  const chunks: Buffer[] = [];
  const res = {
    setHeader(name: string, value: string) { headers[name.toLowerCase()] = value; },
    writeHead(code: number, hdrs?: Record<string, string>) {
      status = code;
      if (hdrs) {
        for (const [k, v] of Object.entries(hdrs)) headers[k.toLowerCase()] = v;
      }
      return res;
    },
    end(chunk?: string | Buffer) {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    },
  } as unknown as ServerResponse;
  return { req, res, getResponse: () => ({ status, headers, body: Buffer.concat(chunks).toString("utf8") }) };
}

test("7.T1 parseClientMessage enforces dev vs preview mode allowlists and validates schemas", () => {
  const devMessages: unknown[] = [
    { type: "play", frame: 0, fps: 30, loop: true },
    { type: "pause", frame: 10 },
    { type: "seek", frame: 5, scale: 0.5, interactive: true, pass: "draft" },
    { type: "fps", fps: 24 },
    { type: "loop", loop: false },
    { type: "camera:orbit", theta: 0.5, phi: 0.2, interactive: true },
    { type: "camera:pan", x: 10, y: -5 },
    { type: "camera:preset", presetId: "hero" },
    { type: "camera:reset" },
    { type: "layer:visibility", targetKind: "track", targetId: "main", visible: false },
    { type: "layer:solo", targetId: "main", solo: true },
    { type: "layer:mute", targetId: "audio-0", muted: true },
    { type: "effects:mode", mode: "fast" },
    { type: "preview:frame", frame: 2, pass: "final", requestSeq: 9 },
    { type: "export/start", format: "svg", out: "frame.svg", token: "tok" },
  ];

  for (const msg of devMessages) {
    assert.equal(parseClientMessage(msg, "dev").ok, true, `expected dev acceptance for ${JSON.stringify(msg)}`);
  }

  // Invalid schema fields fail in dev mode
  assert.equal(parseClientMessage({ type: "fps", fps: "fast" }, "dev").ok, false);
  assert.equal(parseClientMessage({ type: "seek", frame: 1, extraField: 99 }, "dev").ok, false);

  // Read-only preview mode (explicit & omitted default) allows ephemeral navigation/playback/seed/effects
  const allowedInPreview = [
    { type: "play" },
    { type: "pause" },
    { type: "seek", frame: 3 },
    { type: "fps", fps: 30 },
    { type: "loop", loop: true },
    { type: "camera:pan", x: 1, y: 2 },
    { type: "camera:preset", presetId: "cam1" },
    { type: "layer:visibility", targetId: "t1", visible: false },
    { type: "layer:solo", targetId: "t1", solo: true },
    { type: "effects:mode", mode: "fast" },
    { type: "effects", mode: "fast" },
    { type: "seed", seed: 42 },
    { type: "audio:bus", bus: "bgm", gain: 0.5 },
  ];
  for (const msg of allowedInPreview) {
    assert.equal(parseClientMessage(msg, "preview").ok, true, `expected read-only allowance for ${JSON.stringify(msg)}`);
    assert.equal(parseClientMessage(msg).ok, true, `expected default read-only allowance for ${JSON.stringify(msg)}`);
  }

  // Write/disk mutations MUST stay blocked in read-only preview with CC1014
  const forbiddenInPreview = [
    { type: "ir/patch", patch: [] },
    { type: "ir/save", path: "x.json" },
    { type: "export/start", format: "mp4" },
    { type: "clip:update", clipId: "c1" },
    { type: "layer:update", targetId: "t1" },
    { type: "persist" },
  ];
  for (const msg of forbiddenInPreview) {
    const resExplicit = parseClientMessage(msg, "preview");
    const resDefault = parseClientMessage(msg);
    assert.equal(resExplicit.ok, false);
    assert.equal(resDefault.ok, false);
    if (!resExplicit.ok) assert.equal(resExplicit.code, "CC1014");
    if (!resDefault.ok) assert.equal(resDefault.code, "CC1014");
  }

  // Read-only allowlist works in preview mode
  assert.equal(parseClientMessage({ type: "select", node: "main" }, "preview").ok, true);
  assert.equal(parseClientMessage({ type: "camera:orbit", theta: 1, phi: 1 }, "preview").ok, true);
  assert.equal(parseClientMessage({ type: "ping" }, "preview").ok, true);
});

test("7.T1 CCFR binary header encodes passFlags, requestSeqLo and WebP format", () => {
  const payload = Buffer.from([1, 2, 3, 4]);
  const draftBuf = encodeFrameBinary(14, 640, 360, FRAME_FORMAT_JPEG, payload, { pass: "draft", requestSeq: 0x00011234 });
  assert.equal(draftBuf.readUInt8(16), FRAME_FORMAT_JPEG);
  assert.equal(draftBuf.readUInt8(17), FRAME_PASS_DRAFT);
  assert.equal(draftBuf.readUInt16BE(18), 0x1234);
  const decodedDraft = decodeFrameBinary(draftBuf);
  assert.equal(decodedDraft.frameIndex, 14);
  assert.equal(decodedDraft.width, 640);
  assert.equal(decodedDraft.height, 360);
  assert.equal(decodedDraft.format, FRAME_FORMAT_JPEG);
  assert.equal(decodedDraft.pass, "draft");
  assert.equal(decodedDraft.requestSeqLo, 0x1234);
  assert.deepEqual(decodedDraft.payload, payload);

  const webpFinal = encodeFrameBinary(7, 1280, 720, FRAME_FORMAT_WEBP, payload, { pass: "final", requestSeq: 42 });
  assert.equal(webpFinal.readUInt8(17), FRAME_PASS_FINAL);
  const decodedWebp = decodeFrameBinary(webpFinal);
  assert.equal(decodedWebp.format, FRAME_FORMAT_WEBP);
  assert.equal(decodedWebp.pass, "final");
  assert.equal(decodedWebp.requestSeqLo, 42);

  const pngDefault = decodeFrameBinary(encodeFrameBinary(0, 10, 10, FRAME_FORMAT_PNG, payload));
  assert.equal(pngDefault.format, FRAME_FORMAT_PNG);
  assert.equal(pngDefault.pass, "final");
  assert.equal(pngDefault.requestSeqLo, 0);
});

test("7.T1 PreviewHost WS dev mode handles transport, camera, layers, effects and token gate", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-7t1-"));
  mkdirSync(join(dir, "src"), { recursive: true });
  const config = getDefaultConfig();
  const comp: Composition = {
    name: "main",
    width: 64,
    height: 64,
    fps: 30,
    duration: 2,
    background: "#000000",
    audio: { sampleRate: 48000, channels: 2, masterVolume: 1 },
    rootTimeline: {
      tracks: [{ name: "main", kind: "visual", clips: [{ type: "solid", color: "#224466", start: 0, duration: 2 } as never] }],
    },
  };
  const project: ManifestProject = {
    rootDir: dir,
    entryPath: join(dir, "main.ts"),
    config,
    hasManifest: true,
    manifest: { timelines: [{ id: "main", name: "main", sceneRefs: [] }] },
  };
  const host = new PreviewHost({
    mode: "dev",
    config,
    project,
    rootDir: dir,
    port: 0,
    host: "127.0.0.1",
    hmr: false,
    configPath: "",
    overrideComposition: comp,
  });

  try {
    const sent: Record<string, unknown>[] = [];
    const client: WsClient = { id: 1, ip: "127.0.0.1", send: (m) => sent.push(m as Record<string, unknown>), sendBinary() {}, close() {} };

    await host.dispatchWsMessage(client, { type: "play", fps: 24, loop: false });
    const playMsg = sent.filter((m) => m.type === "transport:state").at(-1)!;
    assert.deepEqual(validateServerMessage(playMsg), []);
    assert.equal(playMsg.playing, true);
    assert.equal(playMsg.fps, 24);
    assert.equal(playMsg.loop, false);

    await host.dispatchWsMessage(client, { type: "pause", frame: 4 });
    assert.equal(sent.filter((m) => m.type === "transport:state").at(-1)?.playing, false);

    await host.dispatchWsMessage(client, { type: "camera:preset", presetId: "top" });
    assert.equal((sent.filter((m) => m.type === "view:ack").at(-1)?.state as { presetId?: string })?.presetId, "top");

    await host.dispatchWsMessage(client, { type: "layer:visibility", targetKind: "track", targetId: "main", visible: false });
    const layerMsg = sent.filter((m) => m.type === "layers:state").at(-1)!;
    assert.deepEqual(layerMsg.hiddenTrackIds, ["main"]);

    await host.dispatchWsMessage(client, { type: "layer:solo", targetId: "fg", solo: true });
    assert.deepEqual(sent.filter((m) => m.type === "layers:state").at(-1)?.soloTrackIds, ["fg"]);

    await host.dispatchWsMessage(client, { type: "effects:mode", mode: "fast" });
    assert.equal(sent.filter((m) => m.type === "effects:ack").at(-1)?.mode, "fast");

    // Invalid effects:mode and bad export/start token fail with structured codes
    await host.dispatchWsMessage(client, { type: "effects:mode", mode: "bogus" });
    assert.equal(sent.at(-1)?.code, "CC1014");

    await host.dispatchWsMessage(client, { type: "export/start", format: "svg" });
    assert.equal(sent.at(-1)?.code, "CC6001");

    await host.dispatchWsMessage(client, { type: "export/start", format: "svg", token: "wrong" });
    assert.equal(sent.at(-1)?.code, "CC6001");

    // Default read-only PreviewHost allows ephemeral play while blocking write mutations (/persist, POST export, export/start)
    const roHost = new PreviewHost({ config, project, rootDir: dir, port: 0, host: "127.0.0.1", hmr: false, configPath: "", overrideComposition: comp });
    try {
      const roSent: Record<string, unknown>[] = [];
      const roClient: WsClient = { id: 2, ip: "127.0.0.1", send: (m) => roSent.push(m as Record<string, unknown>), sendBinary() {}, close() {} };
      await roHost.dispatchWsMessage(roClient, { type: "play" });
      assert.equal(roSent.filter((m) => m.type === "transport:state").at(-1)?.playing, true);
      await roHost.dispatchWsMessage(roClient, { type: "export/start", format: "svg" });
      assert.equal(roSent.at(-1)?.code, "CC1014");
      const { req, res, getResponse } = makeReqRes("POST", "/api/studio/export", JSON.stringify({ format: "svg" }));
      await roHost.dispatchRequest(req, res);
      assert.equal(getResponse().status, 405);
    } finally {
      await roHost.stop();
    }
  } finally {
    await host.stop();
    rmSync(dir, { recursive: true, force: true });
  }
});
