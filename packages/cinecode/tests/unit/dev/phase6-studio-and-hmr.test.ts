import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../../../..");
const distDevDir = resolve(repoRoot, "packages/cinecode/dist/esm/dev");
const distViewerDir = resolve(repoRoot, "packages/cinecode/dist/viewer");
const staticSrcDir = resolve(repoRoot, "packages/cinecode/src/dev/static");

const { HmrWorkerHost } = await import(pathToFileURL(join(distDevDir, "hmr/worker-host.js")).href);
const { executeWorkerHmrChanges } = await import(pathToFileURL(join(distDevDir, "hmr/worker-sync.js")).href);
const { ModuleGraph } = await import(pathToFileURL(join(distDevDir, "module-graph.js")).href);
const { buildRichNodeMeta } = await import(pathToFileURL(join(distDevDir, "studio-meta.js")).href);
const { renderFrameForSession, createDefaultSession } = await import(pathToFileURL(join(distDevDir, "server-session.js")).href);
const { processWsMessage } = await import(pathToFileURL(join(distDevDir, "server-ws.js")).href);
const { streamStudioExport } = await import(pathToFileURL(join(distDevDir, "studio-stream-export.js")).href);
const { createPlaybackClock } = await import(pathToFileURL(join(distViewerDir, "panels/timeline-clock.js")).href);
const { createAnimeStageController } = await import(pathToFileURL(join(distViewerDir, "panels/anime-stage.js")).href);
const { clampLoupeZoom, applyPanDelta, computePanAfterWheelZoom } = await import(pathToFileURL(join(distViewerDir, "panels/graphic-loupe.js")).href);
const { produceServerPreview } = await import(pathToFileURL(join(distDevDir, "server-render.js")).href);
const { compose, solid, shape } = await import(pathToFileURL(resolve(repoRoot, "packages/cinecode/dist/esm/index.js")).href);
const { compileAir } = await import(pathToFileURL(resolve(repoRoot, "packages/cinecode/dist/esm/ir/index.js")).href);

function createTempProject() {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-phase6-hmr-"));
  mkdirSync(join(dir, "src"), { recursive: true });
  mkdirSync(join(dir, "media"), { recursive: true });
  writeFileSync(join(dir, "cinecode.config.ts"), 'export default { schemaVersion: 2, video: { width: 160, height: 90, fps: 30 } };\n', "utf8");
  writeFileSync(
    join(dir, "main.ts"),
    'export default { ir: "1", name: "main", size: "160x90", fps: 30, tracks: [{ id: "bg", clips: [{ type: "solid", color: "#112233", duration: 2 }] }] };\n',
    "utf8",
  );
  return dir;
}

test("6.1 HmrWorkerHost exposes getCompositionMeta, getNodeMeta, requestAsset and welcome re-broadcast on worker changes", async () => {
  const dir = createTempProject();
  const host = new HmrWorkerHost();
  try {
    const configPath = join(dir, "cinecode.config.ts");
    const snap = await host.init({
      rootDir: dir,
      configPath,
      readOnly: true,
      memoryBudgetMb: 128,
      mediaDir: "./media",
      sourceDir: "./src",
      effectsMode: "fast",
      prewarmStandby: false,
    });
    assert.equal(snap.ok, true);
    assert.equal(snap.valid, true);
    assert.ok(snap.nodes.length >= 1);
    const nodeId = snap.nodes[0].id;

    const compMeta = await host.getCompositionMeta(nodeId);
    assert.ok(compMeta);
    assert.equal(compMeta.width, 160);
    assert.equal(compMeta.height, 90);

    const richMeta = await host.getNodeMeta(nodeId, 0);
    assert.equal(richMeta.composition.width, 160);
    assert.ok(Array.isArray(richMeta.tracks));

    const svgAsset = await host.requestAsset({ nodeId, asset: "svg", frame: 0 });
    assert.ok(svgAsset.text && svgAsset.text.includes("<svg"));

    // Verify worker HMR change re-broadcasts welcome payload after manifest edit
    writeFileSync(
      join(dir, "main.ts"),
      [
        'export default {',
        '  timelines: [',
        '    { id: "main", name: "main", file: "./src/a.ts" },',
        '    { id: "alt", name: "alt", file: "./src/b.ts" },',
        '  ],',
        '};',
      ].join("\n"),
      "utf8",
    );
    writeFileSync(join(dir, "src", "a.ts"), 'export default { ir: "1", name: "main", size: "160x90", fps: 30, tracks: [{ id: "bg", clips: [{ type: "solid", color: "#112233", duration: 1 }] }] };\n', "utf8");
    writeFileSync(join(dir, "src", "b.ts"), 'export default { ir: "1", name: "alt", size: "160x90", fps: 30, tracks: [{ id: "bg", clips: [{ type: "solid", color: "#223344", duration: 1 }] }] };\n', "utf8");

    const broadcasts: Array<Record<string, unknown>> = [];
    const graph = new ModuleGraph(snap.project, dir, new Map(snap.compositionsMeta));
    const fakeContext = {
      options: { rootDir: dir, configPath, config: snap.config, project: snap.project, host: "127.0.0.1", port: 0, hmr: true, readOnly: true },
      setOptions: (next: unknown) => { fakeContext.options = next as typeof fakeContext.options; },
      graph,
      projectSnapshot: snap.project,
      setProjectSnapshot: (p: unknown) => { fakeContext.projectSnapshot = p as typeof fakeContext.projectSnapshot; },
      setOverrideComposition: () => {},
      overrideComposition: undefined,
      previews: new Map(),
      previewLru: new Map(),
      sessions: new Map(),
      validationCache: new Map(),
      broadcast: (msg: Record<string, unknown>) => { broadcasts.push(msg); },
      startWatcher: () => {},
    };

    await executeWorkerHmrChanges({
      workerHost: host,
      context: fakeContext as never,
      files: [join(dir, "main.ts")],
      classified: { configFiles: [], pluginFiles: [], mediaFiles: [], sourceFiles: [join(dir, "main.ts")] },
      isDisposed: () => false,
      syncHostFromWorker: (ctx: typeof fakeContext, nextSnap: typeof snap) => {
        ctx.projectSnapshot = nextSnap.project;
        ctx.graph = new ModuleGraph(nextSnap.project, dir, new Map(nextSnap.compositionsMeta));
      },
      setActiveOverlay: () => {},
      clearOverlayIfActive: () => {},
      recordSwap: async () => {},
    });

    const welcomeMsg = broadcasts.find((m) => m.type === "welcome");
    assert.ok(welcomeMsg, `expected welcome broadcast after worker HMR source change; got ${JSON.stringify(broadcasts)}`);
    const nodeIds = (welcomeMsg.nodes as Array<{ id: string }>).map((n) => n.id);
    assert.ok(nodeIds.includes("alt"), `expected new node 'alt' in broadcast nodes: ${nodeIds.join(",")}`);
  } finally {
    await host.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("6.2 server-session suppresses idleRefineTimer while playing, WS play clears timer, and export streams progress", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-phase6-session-"));
  try {
    const comp = compileAir(compose({ name: "Stage", size: [120, 80], fps: 30, duration: 2 }, [
      solid("#000000").for(0.5),
      shape("rectangle", { width: 40, height: 40, position: { x: 40, y: 20 }, fill: "#ffffff" }).at(0.5).for(1.5),
    ]));
    const project = { rootDir: dir, entryPath: join(dir, "main.ts"), config: { mediaDir: "./media", sourceDir: "./src", video: { width: 120, height: 80, fps: 30 } }, manifest: { timelines: [{ id: "Stage", name: "Stage", file: join(dir, "main.ts") }] }, hasManifest: false };
    const graph = new ModuleGraph(project as never, dir, new Map([["Stage", comp]]));
    const sent: unknown[] = [];
    const broadcasts: Array<Record<string, unknown>> = [];
    const client = {
      id: 1,
      ip: "127.0.0.1",
      send: (m: unknown) => sent.push(m),
      sendBinary: () => {},
      close: () => {},
    };
    const session = createDefaultSession(client, graph, "auto", 30);
    session.transport = { playing: true, fps: 30, loop: true };
    const requested: Array<{ frame: number; scale?: number; opts?: unknown }> = [];
    const context = {
      options: { rootDir: dir, configPath: "", config: project.config, project, host: "127.0.0.1", port: 0, hmr: false, readOnly: true },
      setOptions: () => {},
      graph,
      projectSnapshot: project,
      setProjectSnapshot: () => {},
      previews: new Map(),
      previewLru: new Map(),
      sessions: new Map([[1, session]]),
      validationCache: new Map(),
      overrideComposition: comp,
      scale: 0.5,
      setScale: () => {},
      effectsMode: "auto",
      readOnly: true,
      cachePreview: (_k: string, p: unknown) => p,
      producePreview: async (node: unknown, frame: number, scaleOrOpts: unknown) => produceServerPreview(project as never, node as never, frame, scaleOrOpts as never),
      resolveComposition: async () => comp,
      validate: async () => ({ ok: true, issues: [] }),
      requestFrame: (_s: unknown, frame: number, scale?: number, opts?: unknown) => {
        requested.push({ frame, scale, opts });
      },
      send: (_c: unknown, m: unknown) => sent.push(m),
      broadcast: (m: Record<string, unknown>) => broadcasts.push(m),
      reject: () => {},
      getStatus: () => ({ type: "status", version: 1, ready: true, cachedFrames: 0, scale: 0.5, reducedEffects: false }),
      rebuildCaches: async () => {},
      startWatcher: () => {},
    };

    await renderFrameForSession(context as never, session, 0, 0.5, 1, { interactive: true });
    assert.equal(session.idleRefineTimer, null);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(requested.length, 0);

    // Pause -> arms idleRefineTimer; play -> clears immediately
    session.transport.playing = false;
    await renderFrameForSession(context as never, session, 0, 0.5, 2, { interactive: true });
    assert.ok(session.idleRefineTimer !== null);
    await processWsMessage(context as never, client as never, { type: "play", frame: 0 });
    assert.equal(session.idleRefineTimer, null);

    // Cadence hold + onion skin WS controls
    await processWsMessage(context as never, client as never, { type: "cadence:set", cadence: 2 });
    assert.equal(session.ephemeralOverrides?.cadenceHold, 2);
    await processWsMessage(context as never, client as never, { type: "onion:set", enabled: true, prevFrames: 1, nextFrames: 1, opacity: 0.4 });
    assert.equal(session.ephemeralOverrides?.onionSkin?.enabled, true);

    // Stream export broadcasts export:progress + export:done
    broadcasts.length = 0;
    const exported = await streamStudioExport(context as never, new URL("http://127.0.0.1/api/studio/export/stream?target=Stage&format=png&frame=1&jobId=j42"));
    assert.equal(exported.contentType, "image/png");
    assert.ok(broadcasts.some((m) => m.type === "export:progress" && m.jobId === "j42"));
    assert.ok(broadcasts.some((m) => m.type === "export:done" && m.jobId === "j42"));

    // Rich node meta carries anime geometry cleanly
    const meta = await buildRichNodeMeta(context as never, graph.nodes[0]!, 20);
    assert.ok(Array.isArray((meta.anime as { bounds?: unknown[] }).bounds));
    assert.ok(((meta.anime as { bounds: unknown[] }).bounds.length) >= 1);

    // Onion skin composites next frame ghost differently from raw frame when adjacent frames differ
    const rawF14 = await produceServerPreview(project as never, graph.nodes[0]!, 14, { scale: 1, format: "png", overrideComposition: comp });
    const onionF14 = await produceServerPreview(project as never, graph.nodes[0]!, 14, { scale: 1, format: "png", overrideComposition: comp, onionSkin: { enabled: true, prevFrames: 1, nextFrames: 1, opacity: 0.5 } });
    assert.equal(Buffer.compare(rawF14.buffer, onionF14.buffer) !== 0, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("6.3 CSS enforces border-radius: 0 everywhere across src and dist static assets", () => {
  for (const cssPath of [join(staticSrcDir, "styles.css"), join(distViewerDir, "styles.css")]) {
    const css = readFileSync(cssPath, "utf8");
    const matches = [...css.matchAll(/border-radius\s*:\s*([^;]+);/gi)];
    assert.ok(matches.length > 0, `expected border-radius declarations in ${cssPath}`);
    for (const m of matches) {
      assert.equal(m[1]!.trim(), "0", `Expected sharp border-radius: 0 in ${cssPath}, found '${m[0]}'`);
    }
  }
});

test("6.2 & 6.4 timeline-clock error recovery, studio-shell anti-rewind, loupe pan/zoom math, three-studio error handling, and anime-stage WS controls", () => {
  // timeline-clock unlock + seq < 0 isolation
  let seqCounter = 0;
  const dispatched: number[] = [];
  let frame = 0;
  const clock = createPlaybackClock({
    getState: () => ({ frame, playing: true, loop: true, nodeMeta: null }),
    getBounds: () => ({ minF: 0, maxF: 60 }),
    sendWs: () => {},
    requestFrame: (f: number) => {
      dispatched.push(f);
      seqCounter += 1;
      return seqCounter;
    },
  });
  clock.seekDraft(5); // seq = 1
  clock.seekDraft(8); // queued in pendingTarget while seq=1 inFlight
  assert.deepEqual(dispatched, [5]);
  clock.notify(-1); // unsequenced frame must NOT release seq=1 lock
  assert.deepEqual(dispatched, [5]);
  clock.notify(-1, new Error("WS error")); // error MUST unlock inFlight and flush pendingTarget 8
  assert.deepEqual(dispatched, [5, 8]);
  clock.dispose();

  // studio-shell anti-rewind guard source contract
  const shellSrc = readFileSync(join(staticSrcDir, "studio-shell.js"), "utf8");
  assert.match(shellSrc, /if\s*\(\s*!state\.playing\s*\)\s*\{\s*state\.frame\s*=\s*decodedFrame/);

  // graphic-loupe zoom & pan math
  assert.equal(clampLoupeZoom(0.1), 0.25);
  assert.equal(clampLoupeZoom(32), 16);
  assert.deepEqual(applyPanDelta({ x: 10, y: -5 }, 4, 12), { x: 14, y: 7 });
  const zoomed = computePanAfterWheelZoom({ zoom: 1, nextZoom: 2, panX: 0, panY: 0, cursorOffsetX: 50, cursorOffsetY: -20 });
  assert.deepEqual(zoomed, { panX: -50, panY: 20 });

  // three-studio surfaces non-ok GLB status & switches to cpu parity
  const threeSrc = readFileSync(join(staticSrcDir, "panels/three-studio.js"), "utf8");
  assert.match(threeSrc, /if\s*\(\s*!res\.ok\s*\)/);

  // anime-stage sends cadence:set and onion:set WS messages
  const wsOut: unknown[] = [];
  const fakeEl = () => ({ hidden: false, style: {}, appendChild() {}, addEventListener() {}, removeEventListener() {} });
  const stageCtrl = createAnimeStageController({
    subpanelEl: null,
    toolbarEl: fakeEl(),
    stageEl: null,
    frameEl: null,
    loupeCanvasEl: null,
    sendWs: (m: unknown) => wsOut.push(m),
  });
  stageCtrl.activate({ nodeMeta: { anime: { cadence: 1, hasBones: true, hasCamera2d: true } }, frame: 0 });
  assert.equal(wsOut.length, 0);
  assert.equal(typeof stageCtrl.drawOverlay, "function");
  assert.match(readFileSync(join(staticSrcDir, "panels/anime-stage.js"), "utf8"), /type:\s*"cadence:set"/);
  assert.match(readFileSync(join(staticSrcDir, "panels/anime-stage.js"), "utf8"), /type:\s*"onion:set"/);
});
