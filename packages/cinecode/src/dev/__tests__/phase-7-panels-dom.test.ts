import assert from "node:assert/strict";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const panelsDir = resolve(here, "..", "..", "..", "src", "dev", "static", "panels");

class MockElement {
  tagName: string;
  className = "";
  textContent = "";
  children: MockElement[] = [];
  style: Record<string, string> = {};
  listeners = new Map<string, Array<(ev?: unknown) => void>>();
  hidden = false;
  disabled = false;
  value = "";
  type = "";
  src = "";
  alt = "";
  title = "";
  download = "";
  href = "";
  min = "";
  max = "";
  step = "";
  selected = false;
  naturalWidth = 100;
  naturalHeight = 100;
  clientWidth = 400;
  clientHeight = 200;
  width = 400;
  height = 200;
  scrollLeft = 0;
  classList = {
    toggle: (_cls: string, _on?: boolean) => {},
    remove: (_cls: string) => {},
  };
  ctx2dCalls = { getImageData: 0, drawImage: 0 };

  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }
  get firstChild(): MockElement | null { return this.children[0] ?? null; }
  appendChild(c: MockElement): MockElement { this.children.push(c); return c; }
  append(...nodes: MockElement[]): void { for (const n of nodes) this.children.push(n); }
  removeChild(c: MockElement): MockElement { this.children = this.children.filter((x) => x !== c); return c; }
  addEventListener(type: string, fn: (ev?: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  removeEventListener(type: string, fn: (ev?: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    this.listeners.set(type, list.filter((x) => x !== fn));
  }
  dispatch(type: string, ev: unknown = {}): void {
    for (const fn of this.listeners.get(type) ?? []) fn(ev);
  }
  click(): void { this.dispatch("click", { stopPropagation() {} }); }
  querySelector(): MockElement | null { return null; }
  getAttribute(): string | null { return null; }
  getBoundingClientRect() { return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight }; }
  getContext(kind: string) {
    if (kind === "2d") {
      return {
        fillStyle: "", strokeStyle: "", lineWidth: 1, font: "",
        clearRect() {}, fillRect() {}, strokeRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, fillText() {},
        drawImage: () => { this.ctx2dCalls.drawImage += 1; },
        getImageData: () => { this.ctx2dCalls.getImageData += 1; return { data: [10, 20, 30, 255] }; },
      };
    }
    return null;
  }
}

function collectText(el: MockElement): string {
  return [el.textContent, ...el.children.map(collectText)].filter(Boolean).join("\n");
}

function installMockGlobals() {
  const winListeners = new Map<string, Set<unknown>>();
  let canvasAllocations = 0;
  let totalAddedWinListeners = 0;
  const g = globalThis as Record<string, unknown>;
  const origDoc = g.document;
  const origWin = g.window;
  const origRaf = g.requestAnimationFrame;
  const origCaf = g.cancelAnimationFrame;

  g.document = {
    body: new MockElement("body"),
    createElement: (tag: string) => {
      if (tag === "canvas") canvasAllocations += 1;
      return new MockElement(tag);
    },
  };
  g.window = {
    addEventListener: (type: string, fn: unknown) => {
      totalAddedWinListeners += 1;
      const set = winListeners.get(type) ?? new Set();
      set.add(fn);
      winListeners.set(type, set);
    },
    removeEventListener: (type: string, fn: unknown) => {
      winListeners.get(type)?.delete(fn);
    },
  };
  g.requestAnimationFrame = () => 1;
  g.cancelAnimationFrame = () => {};

  return {
    winListeners,
    getTotalAddedWinListeners: () => totalAddedWinListeners,
    getCanvasAllocations: () => canvasAllocations,
    restore: () => {
      g.document = origDoc;
      g.window = origWin;
      g.requestAnimationFrame = origRaf;
      g.cancelAnimationFrame = origCaf;
    },
  };
}

test("P7.T2 & T3 DOM/Canvas/WebGL zero-leak panels & controls contract", async () => {
  const env = installMockGlobals();
  try {
    const { createErrorOverlayController } = await import(pathToFileURL(join(panelsDir, "error-overlay.js")).href) as {
      createErrorOverlayController: (opts: unknown) => { render: (s: unknown) => void; show: () => void; clearOverlay: () => void };
    };
    const { createTimelineNleController } = await import(pathToFileURL(join(panelsDir, "timeline-nle.js")).href) as {
      createTimelineNleController: (opts: unknown) => { render: (s: unknown) => void; dispose: () => void; setIn: (f: number) => void; setOut: (f: number) => void };
    };
    const { createThreeStudioController } = await import(pathToFileURL(join(panelsDir, "three-studio.js")).href) as {
      createThreeStudioController: (opts: unknown) => {
        activate: (id: string, f?: number) => Promise<void>;
        renderToolbar: (el: unknown, s: unknown) => void;
        dispose: () => void;
      };
    };
    const { createGraphicLoupeController } = await import(pathToFileURL(join(panelsDir, "graphic-loupe.js")).href) as {
      createGraphicLoupeController: (opts: unknown) => {
        activate: (s: unknown, v: boolean) => Promise<void>;
        renderToolbar: (el: unknown, s: unknown) => void;
        dispose: () => void;
      };
    };
    const { createExportModalController } = await import(pathToFileURL(join(panelsDir, "export-modal.js")).href) as {
      createExportModalController: (opts: unknown) => { open: (f?: string) => void; render: (s: unknown) => void };
    };
    const { createProfilerController } = await import(pathToFileURL(join(panelsDir, "profiler.js")).href) as {
      createProfilerController: (opts: unknown) => { activate: (s: unknown) => void; render: (s: unknown) => void };
    };
    const { createDataVizController } = await import(pathToFileURL(join(panelsDir, "dataviz-panel.js")).href) as {
      createDataVizController: (opts: unknown) => { activate: (s: unknown) => void; render: (s: unknown) => void };
    };
    const { createAudioDawController } = await import(pathToFileURL(join(panelsDir, "audio-daw.js")).href) as {
      createAudioDawController: (opts: unknown) => { activate: (s: unknown, a: boolean) => Promise<void> };
    };
    const { createPdfStudioController } = await import(pathToFileURL(join(panelsDir, "pdf-studio.js")).href) as {
      createPdfStudioController: (opts: unknown) => { activate: (s: unknown) => void; renderToolbar: (t: unknown, s: unknown) => void; deactivate: () => void };
    };

    // 1. ErrorOverlay renders code frame & clears cleanly on error:cleared
    const overlayRoot = new MockElement("div");
    const overlay = createErrorOverlayController({ overlayRootEl: overlayRoot, onDismiss: () => {} });
    const errState = {
      activeOverlay: {
        code: "CC1009",
        source: "hmr",
        message: "Missing helper module",
        file: "src/scene.ts",
        line: 2,
        column: 1,
        codeFrame: "  1 | const a = 1;\n> 2 | import './nope';\n    | ^~~~~~",
        fixHint: "Create src/nope.ts",
        docs: "messages/cc1009.md",
        errors: [],
      },
      errors: [],
    };
    overlay.show();
    overlay.render(errState);
    assert.equal(overlayRoot.hidden, false);
    const ovText = collectText(overlayRoot);
    assert.ok(ovText.includes("CC1009") && ovText.includes("src/scene.ts:2:1") && ovText.includes("Create src/nope.ts"));
    overlay.clearOverlay();
    assert.equal(overlayRoot.hidden, true);

    // 2. Timeline NLE O(1) window listeners across 1,000 frame renders + still auto-hide
    const dock = new MockElement("footer");
    const sub = new MockElement("div");
    const nleBaseBefore = env.getTotalAddedWinListeners();
    const timeline = createTimelineNleController({
      dockEl: dock, subtitleEl: sub, getState: () => st, sendWs: () => {}, onSeek: () => {}, onCaptureStill: () => {},
    });
    const st: Record<string, unknown> = {
      selected: { id: "main", kind: "timeline" },
      readOnly: true,
      frame: 0,
      playing: false,
      loop: true,
      layers: { hiddenTrackIds: [], soloTrackIds: [], mutedTrackIds: [] },
      nodeMeta: {
        isSingleStill: false,
        composition: { frames: 60, fps: 30, duration: 2 },
        tracks: [{ id: "t1", name: "t1", kind: "subtitle", clips: [{ type: "subtitle", start: 0, duration: 2, cues: [{ id: 1, startTime: 0, endTime: 2, text: "Hello World Cue" }] }] }],
      },
    };
    for (let f = 0; f < 1000; f += 1) {
      st.frame = f % 60;
      timeline.render(st);
    }
    assert.equal(env.getTotalAddedWinListeners() - nleBaseBefore, 2, "Only 2 window pointer listeners allowed across 1000 ticks");
    assert.ok(collectText(dock).includes("Hello World Cue"), "Subtitle clip must display parsed cue text");
    (st.nodeMeta as Record<string, unknown>).isSingleStill = true;
    timeline.render(st);
    assert.equal(dock.hidden, true, "Single still target must hide NLE dock");
    timeline.dispose();

    // 3. ThreeStudio disposes VAOs & VBOs across 100 GLB reloads (0 GPU leaks)
    let liveVaos = 0;
    let liveVbos = 0;
    const glCanvas = new MockElement("canvas");
    const glMock = {
      DEPTH_TEST: 1, BLEND: 2, SRC_ALPHA: 3, ONE_MINUS_SRC_ALPHA: 4, ARRAY_BUFFER: 5, ELEMENT_ARRAY_BUFFER: 6, STATIC_DRAW: 7, FLOAT: 8, UNSIGNED_INT: 9, TRIANGLES: 10, LINES: 11, VERTEX_SHADER: 12, FRAGMENT_SHADER: 13, COMPILE_STATUS: 14, LINK_STATUS: 15,
      enable() {}, blendFunc() {}, viewport() {}, clearColor() {}, clear() {}, useProgram() {}, bindVertexArray() {}, bindBuffer() {}, bufferData() {}, enableVertexAttribArray() {}, vertexAttribPointer() {}, uniformMatrix4fv() {}, uniform3fv() {}, uniform4fv() {}, uniform1f() {}, uniform1i() {}, drawElements() {},
      createShader: () => ({}), shaderSource() {}, compileShader() {}, getShaderParameter: () => true, getShaderInfoLog: () => "",
      createProgram: () => ({}), attachShader() {}, linkProgram() {}, getProgramParameter: () => true, getProgramInfoLog: () => "",
      getAttribLocation: () => 0, getUniformLocation: () => 0,
      createVertexArray: () => { liveVaos += 1; return {}; },
      deleteVertexArray: () => { liveVaos -= 1; },
      createBuffer: () => { liveVbos += 1; return {}; },
      deleteBuffer: () => { liveVbos -= 1; },
    };
    glCanvas.getContext = (k: string) => (k === "webgl2" ? glMock : null) as never;

    // Minimal valid GLB header + JSON/BIN with 1 box mesh (3 verts)
    const gltfJson = JSON.stringify({
      asset: { version: "2.0" },
      scenes: [{ nodes: [0] }],
      nodes: [{ name: "box", mesh: 0 }],
      meshes: [{ name: "box", primitives: [{ attributes: { POSITION: 0 } }] }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3" }],
      bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
    });
    const jPad = Buffer.from(gltfJson.padEnd(Math.ceil(gltfJson.length / 4) * 4, " "), "utf8");
    const binPad = Buffer.alloc(36);
    const glbBuf = Buffer.alloc(12 + 8 + jPad.length + 8 + binPad.length);
    glbBuf.writeUInt32LE(0x46546c67, 0);
    glbBuf.writeUInt32LE(2, 4);
    glbBuf.writeUInt32LE(glbBuf.length, 8);
    glbBuf.writeUInt32LE(jPad.length, 12);
    glbBuf.writeUInt32LE(0x4e4f534a, 16);
    jPad.copy(glbBuf, 20);
    glbBuf.writeUInt32LE(binPad.length, 20 + jPad.length);
    glbBuf.writeUInt32LE(0x004e4942, 24 + jPad.length);

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (u: unknown) => {
      const urlStr = String(u);
      if (urlStr.includes("scene.glb")) return { ok: true, arrayBuffer: async () => glbBuf.buffer.slice(glbBuf.byteOffset, glbBuf.byteOffset + glbBuf.byteLength) };
      if (urlStr.includes("scene-state")) return { ok: true, json: async () => ({ nodes: [], cameras: [{ id: "cam1", name: "Hero Cam", position: [0, 0, 5], target: [0, 0, 0] }] }) };
      if (urlStr.includes("/svg")) return { ok: false };
      return { ok: true, json: async () => ({}) };
    }) as unknown as typeof fetch;

    try {
      const three = createThreeStudioController({
        glCanvasEl: glCanvas, frameEl: new MockElement("img"), emptyEl: new MockElement("div"),
        outlinerSectionEl: new MockElement("section"), outlinerTreeEl: new MockElement("div"),
        sendWs: () => {}, nextSeq: () => 1, onSelectMesh: () => {}, onRequestExport: () => {},
      });
      for (let i = 0; i < 100; i += 1) {
        await three.activate("spin", i);
      }
      assert.equal(liveVaos, 1, `Expected 1 live VAO after 100 reloads, got ${liveVaos}`);
      assert.equal(liveVbos, 3, `Expected 3 live VBOs after 100 reloads, got ${liveVbos}`);
      three.dispose();
      assert.equal(liveVaos, 0);
      assert.equal(liveVbos, 0);

      // 4. GraphicLoupe allocates 0 canvases on 100 image loads without hover
      const frameImg = new MockElement("img");
      const subPanel = new MockElement("section");
      const allocsBefore = env.getCanvasAllocations();
      let steppedSeed = 0;
      const loupe = createGraphicLoupeController({
        stageEl: new MockElement("div"), frameEl: frameImg, loupeCanvasEl: new MockElement("canvas"),
        subpanelEl: subPanel, hudEl: new MockElement("div"), onSamplePixel: () => {}, onStepSeed: (s: number) => { steppedSeed = s; },
      });
      await loupe.activate({ selected: { id: "v1", kind: "vector" }, frame: 0 }, true);
      for (let i = 0; i < 100; i += 1) frameImg.dispatch("load");
      assert.equal(env.getCanvasAllocations(), allocsBefore, "Lazy sampler must allocate 0 canvases on frame load without hover");
      const buttons: MockElement[] = [];
      const findBtns = (el: MockElement) => {
        if (el.tagName === "BUTTON") buttons.push(el);
        for (const c of el.children) findBtns(c);
      };
      findBtns(subPanel);
      buttons.find((b) => b.textContent === "Step Seed")?.click();
      assert.equal(steppedSeed, 1);
      loupe.dispose();

      // 5. Read-only ExportModal renders only streaming download (zero token input)
      const modalRoot = new MockElement("div");
      const exModal = createExportModalController({ modalRootEl: modalRoot, getWriteToken: () => "", setWriteToken: () => {} });
      exModal.open("webp");
      exModal.render({ readOnly: true, selected: { id: "main" }, frame: 2 });
      const modalText = collectText(modalRoot);
      assert.ok(modalText.includes("Download Stream"));
      assert.equal(modalText.includes("Write to outputDir"), false);

      // 6. DataViz live interpolated value & Profiler bars render cleanly
      const dv = createDataVizController({ subpanelEl: subPanel });
      dv.activate({
        frame: 15,
        selected: { id: "dv" },
        nodeMeta: {
          composition: { fps: 30 },
          dataVizSeries: [{ name: "Sales", chartType: "bar", labels: ["A"], series: [{ name: "Sales", values: [100] }], palette: ["#38bdf8"], unit: "$", start: 0, duration: 2, animDuration: 1 }],
        },
      });
      assert.ok(collectText(subPanel).includes("50.00"), "Frame 15 / 30fps must interpolate 50% -> 50.00");

      const prof = createProfilerController({ subpanelEl: subPanel });
      prof.activate({
        profilerHistory: [{
          frame: 5, totalMs: 12.4, cached: false, pass: "final",
          profile: { totalMs: 12.4, postProcessingMs: 1.2, reused: false, boundsMisses: {}, clips: [{ clipId: "c1", name: "hero", type: "solid", trackIndex: 0, mode: "direct", ms: 8.5 }], effects: [] },
        }],
      });
      assert.ok(collectText(subPanel).includes("hero [solid]") && collectText(subPanel).includes("8.50ms"));
      const origFetchAudio = globalThis.fetch;
      globalThis.fetch = (async () => ({
        ok: true,
        json: async () => ({ sampleRate: 48000, duration: 2, peaks: [0.5], integratedLufs: -14.2, shortTermLufs: -13.1, truePeakDb: -1.5 }),
      })) as unknown as typeof fetch;
      const daw = createAudioDawController({ subpanelEl: subPanel, emptyEl: new MockElement("div"), frameEl: new MockElement("img"), sendWs: () => {} });
      await daw.activate({
        selected: { id: "bgm", kind: "audio" },
        readOnly: true,
        layers: { soloTrackIds: [], mutedTrackIds: [] },
        nodeMeta: { tracks: [{ id: "vox", name: "vox", kind: "audio", muted: false }] },
      }, true);
      globalThis.fetch = origFetchAudio;
      const dawText = collectText(subPanel);
      assert.ok(dawText.includes("-14.2 LUFS") && dawText.includes("-1.5 dBTP"), "AudioDaw must show upfront LUFS/dBTP before Play");
      assert.ok(dawText.includes("S:vox") && dawText.includes("Export MP3") && dawText.includes("Export FLAC"));

      const pdfGallery = new MockElement("div");
      const pdfSt = createPdfStudioController({
        loupeCanvasEl: new MockElement("canvas"), pdfGalleryEl: pdfGallery, frameEl: new MockElement("img"),
        emptyEl: new MockElement("div"), stageEl: new MockElement("div"), subpanelEl: subPanel, onSeekPage: () => {},
      });
      pdfSt.activate({ selected: { id: "deck", kind: "document" }, frame: 0, nodeMeta: { pages: 3, composition: { width: 612, height: 792 }, tracks: [] } });
      pdfSt.renderToolbar(new MockElement("div"), { selected: { id: "deck" } });
      assert.ok(collectText(pdfGallery).includes("Page 1 / 3"));
      pdfSt.deactivate();
    } finally {
      globalThis.fetch = origFetch;
    }
  } finally {
    env.restore();
  }
});
