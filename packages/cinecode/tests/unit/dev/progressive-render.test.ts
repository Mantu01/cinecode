import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { getDefaultConfig } from "../../../dist/esm/config/schema.js";
import type { Composition } from "../../../dist/esm/core/types/index.js";
import { defineEffect } from "../../../dist/esm/effects/engine.js";
import { getExtensions } from "../../../dist/esm/extensions/index.js";
import type { ManifestProject } from "../../../dist/esm/manifest/index.js";
import { PreviewEngine, shouldSkipPreviewEffect } from "../../../dist/esm/renderer/preview-engine.js";
import { decodeFrameBinary } from "../../../dist/esm/dev/protocol.js";
import { PreviewHost } from "../../../dist/esm/dev/server.js";
import type { WsClient } from "../../../dist/esm/dev/transport.js";

async function waitFor(predicate: () => boolean, timeoutMs = 4000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error("Timed out waiting for async preview event");
    await new Promise((r) => setTimeout(r, 10));
  }
}

function makeLayeredComp(): Composition {
  return {
    name: "layered",
    width: 64,
    height: 64,
    fps: 30,
    duration: 2,
    background: "#000000",
    audio: { sampleRate: 48000, channels: 2, masterVolume: 1 },
    rootTimeline: {
      tracks: [
        {
          name: "bg",
          kind: "visual",
          clips: [
            {
              type: "solid",
              name: "bg-solid",
              color: "#ff0000",
              start: 0,
              duration: 2,
              effects: [{ name: "test-heavy-fx", params: {} }],
            } as never,
          ],
        },
        {
          name: "fg",
          kind: "visual",
          clips: [
            {
              type: "solid",
              name: "fg-solid",
              color: "#0000ff",
              start: 0,
              duration: 2,
              effects: [{ name: "test-essential-heavy-fx", params: {} }],
            } as never,
          ],
        },
      ],
    },
  };
}

test("PreviewEngine skips non-essential heavy effects in fast mode and honors layer visibility/solo", async () => {
  const slot = getExtensions().slot("effect");
  let heavyRuns = 0;
  let essentialRuns = 0;
  let lightRuns = 0;

  slot.register(
    "test-heavy-fx",
    defineEffect({
      name: "test-heavy-fx",
      cost: "heavy",
      params: {},
      process: () => { heavyRuns += 1; },
    }),
  );
  slot.register(
    "test-essential-heavy-fx",
    defineEffect({
      name: "test-essential-heavy-fx",
      cost: "heavy",
      essential: true,
      params: {},
      process: () => { essentialRuns += 1; },
    }),
  );
  slot.register(
    "test-light-fx",
    defineEffect({
      name: "test-light-fx",
      cost: "light",
      params: {},
      process: () => { lightRuns += 1; },
    }),
  );

  try {
    assert.equal(shouldSkipPreviewEffect("test-heavy-fx", "fast"), true);
    assert.equal(shouldSkipPreviewEffect("test-essential-heavy-fx", "fast"), false);
    assert.equal(shouldSkipPreviewEffect("test-light-fx", "fast"), false);
    assert.equal(shouldSkipPreviewEffect("test-heavy-fx", "full"), false);
    assert.equal(shouldSkipPreviewEffect("test-heavy-fx", "off"), true);
    assert.equal(shouldSkipPreviewEffect("test-essential-heavy-fx", "off"), true);

    const engine = new PreviewEngine(makeLayeredComp(), { scale: 0.5, effectsMode: "fast" });
    await engine.render(0);
    assert.equal(heavyRuns, 0, "non-essential heavy effect should be skipped in fast mode");
    assert.equal(essentialRuns, 1, "essential heavy effect should still run in fast mode");

    engine.setEffectsMode("full");
    await engine.render(0);
    assert.equal(heavyRuns, 1);
    assert.equal(essentialRuns, 2);

    // Default layer state renders fg blue track on top
    const fgRes = await engine.render(0);
    const fgPx = fgRes.canvas.getContext("2d").getImageData(4, 4, 1, 1).data;
    assert.ok(fgPx[2]! > 200 && fgPx[0]! < 50, `expected blue top pixel, got [${fgPx.slice(0, 3)}]`);

    // Hiding fg reveals bg red track
    engine.setLayerState({ hiddenTrackIds: ["fg"] });
    const bgRes = await engine.render(0);
    const bgPx = bgRes.canvas.getContext("2d").getImageData(4, 4, 1, 1).data;
    assert.ok(bgPx[0]! > 200 && bgPx[2]! < 50, `expected red revealed pixel, got [${bgPx.slice(0, 3)}]`);

    // Soloing bg hides fg regardless of hiddenTrackIds
    engine.setLayerState({ soloTrackIds: ["bg"] });
    const soloRes = await engine.render(0);
    const soloPx = soloRes.canvas.getContext("2d").getImageData(4, 4, 1, 1).data;
    assert.ok(soloPx[0]! > 200 && soloPx[2]! < 50);

    assert.equal(lightRuns, 0);
    engine.dispose();
  } finally {
    slot.unregister("test-heavy-fx");
    slot.unregister("test-essential-heavy-fx");
    slot.unregister("test-light-fx");
  }
});

test("PreviewHost two-pass scheduler refines draft->final, drops stale requestSeq, and emits audio:info", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-7t2-"));
  mkdirSync(join(dir, "src"), { recursive: true });
  writeFileSync(join(dir, "src", "main.ts"), "export default {};\n");
  writeFileSync(join(dir, "src", "bgm.ts"), "export default { kind: 'audio', duration: 0.2, generate() {} };\n");

  const slot = getExtensions().slot("effect");
  let heavyRuns = 0;
  let essentialRuns = 0;
  slot.register(
    "test-heavy-fx",
    defineEffect({ name: "test-heavy-fx", cost: "heavy", params: {}, process: () => { heavyRuns += 1; } }),
  );
  slot.register(
    "test-essential-heavy-fx",
    defineEffect({ name: "test-essential-heavy-fx", cost: "heavy", essential: true, params: {}, process: () => { essentialRuns += 1; } }),
  );

  const config = getDefaultConfig();
  const comp = makeLayeredComp();
  const project: ManifestProject = {
    rootDir: dir,
    entryPath: join(dir, "main.ts"),
    config,
    hasManifest: true,
    manifest: {
      audio: [{ id: "bgm", name: "BGM", file: "./src/bgm.ts" }],
      timelines: [{ id: "main", name: "main", file: "./src/main.ts", sceneRefs: [] }],
    },
  };
  const host = new PreviewHost({
    mode: "dev",
    effectsMode: "auto",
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
    const jsonMsgs: Record<string, unknown>[] = [];
    const binFrames: ReturnType<typeof decodeFrameBinary>[] = [];
    const client: WsClient = {
      id: 1,
      ip: "127.0.0.1",
      send: (m) => jsonMsgs.push(m as Record<string, unknown>),
      sendBinary: (buf) => binFrames.push(decodeFrameBinary(buf)),
      close() {},
    };

    await host.dispatchWsMessage(client, { type: "select", node: "main" });
    await waitFor(() => jsonMsgs.some((m) => m.type === "frame" && m.pass === "final"));
    jsonMsgs.length = 0;
    binFrames.length = 0;
    heavyRuns = 0;
    essentialRuns = 0;

    // Interactive request produces fast draft (0.5x) immediately, then auto-refines to final (1.0x)
    await host.dispatchWsMessage(client, { type: "frame/request", frame: 1, interactive: true, requestSeq: 5 });
    await waitFor(() => jsonMsgs.some((m) => m.type === "frame" && m.pass === "draft" && m.requestSeq === 5));
    const draftMsg = jsonMsgs.find((m) => m.type === "frame" && m.pass === "draft" && m.requestSeq === 5)!;
    assert.equal(draftMsg.scale, 0.5);
    assert.equal(draftMsg.effectsMode, "fast");
    assert.equal(binFrames[0]?.pass, "draft");
    assert.equal(binFrames[0]?.requestSeqLo, 5);
    assert.equal(heavyRuns, 0, "draft fast pass must skip non-essential heavy effects");
    assert.ok(essentialRuns >= 1, "draft pass still runs essential effects");

    await waitFor(() => jsonMsgs.some((m) => m.type === "frame" && m.pass === "final" && m.requestSeq === 5));
    const finalMsg = jsonMsgs.find((m) => m.type === "frame" && m.pass === "final" && m.requestSeq === 5)!;
    assert.equal(finalMsg.scale, 1);
    assert.equal(finalMsg.effectsMode, "full");
    const finalBin = binFrames.find((b) => b.pass === "final")!;
    assert.equal(finalBin.requestSeqLo, 5);
    assert.ok(heavyRuns >= 1, "final pass runs heavy effects");

    // Never locks scale at 0.1x
    assert.equal(host.currentScale >= 0.5, true);

    // Live layer visibility over WS updates emitted pixels immediately
    jsonMsgs.length = 0;
    binFrames.length = 0;
    await host.dispatchWsMessage(client, { type: "layer:visibility", targetKind: "track", targetId: "fg", visible: false });
    await waitFor(() => jsonMsgs.some((m) => m.type === "frame"));
    const hiddenBin = binFrames.at(-1)!;
    assert.equal(Buffer.compare(hiddenBin.payload, finalBin.payload) !== 0, true);

    // Rapid requestSeq supersedes older in-flight sequences
    jsonMsgs.length = 0;
    binFrames.length = 0;
    await host.dispatchWsMessage(client, { type: "frame/request", frame: 1, interactive: true, requestSeq: 20 });
    await host.dispatchWsMessage(client, { type: "frame/request", frame: 2, interactive: true, requestSeq: 21 });
    await waitFor(() => jsonMsgs.some((m) => m.type === "frame" && m.pass === "final" && m.requestSeq === 21));
    assert.equal(jsonMsgs.some((m) => m.type === "frame" && m.pass === "final" && m.requestSeq === 20), false);

    // Selecting audio node emits audio:info rather than preview:unavailable
    jsonMsgs.length = 0;
    await host.dispatchWsMessage(client, { type: "select", node: "bgm" });
    await waitFor(() => jsonMsgs.some((m) => m.type === "audio:info"));
    const audioInfo = jsonMsgs.find((m) => m.type === "audio:info")!;
    assert.equal(audioInfo.node, "bgm");
    assert.equal(audioInfo.audioUrl, "/api/studio/nodes/bgm/audio.wav");
    assert.equal(audioInfo.waveformUrl, "/api/studio/nodes/bgm/waveform");
    assert.equal(jsonMsgs.some((m) => m.type === "preview:unavailable"), false);
  } finally {
    await host.stop();
    slot.unregister("test-heavy-fx");
    slot.unregister("test-essential-heavy-fx");
    rmSync(dir, { recursive: true, force: true });
  }
});
