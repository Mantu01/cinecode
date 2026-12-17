import assert from "node:assert/strict";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const panelsDir = resolve(here, "../../../src/dev/static/panels");

class MockElement {
  tagName: string;
  className = "";
  textContent = "";
  title = "";
  hidden = false;
  children: MockElement[] = [];
  listeners = new Map<string, Array<(ev?: unknown) => void>>();
  style: Record<string, string> = {};

  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }
  get firstChild(): MockElement | null { return this.children[0] ?? null; }
  appendChild(child: MockElement): MockElement { this.children.push(child); return child; }
  append(...nodes: MockElement[]): void { for (const n of nodes) this.children.push(n); }
  removeChild(child: MockElement): MockElement { this.children = this.children.filter((c) => c !== child); return child; }
  addEventListener(type: string, fn: (ev?: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }
}

function collectText(node: MockElement): string {
  return [node.textContent, ...node.children.map(collectText)].filter(Boolean).join("\n");
}

async function loadExport<T>(file: string, name: string): Promise<T> {
  const mod = await import(pathToFileURL(join(panelsDir, file)).href) as Record<string, unknown>;
  const found = mod[name];
  assert.ok(found, `${file} must export ${name}`);
  return found as T;
}

test("frame transport pairs payloads by sequence and drops stale entries", async () => {
  const createFrameTransport = await loadExport<(opts: unknown) => {
    request: (frame: number, opts?: { scale?: number; pass?: string; interactive?: boolean }) => number;
    remember: (msg: unknown) => void;
    take: (lo: number) => { requestSeq?: number; serverSeq?: number } | null;
    clear: () => void;
  }>("frame-transport.js", "createFrameTransport");
  const sent: Array<Record<string, unknown>> = [];
  let seq = 0;
  const transport = createFrameTransport({
    sendWs: (msg: Record<string, unknown>) => sent.push(msg),
    nextSeq: () => { seq += 1; return seq; },
    limit: 2,
  });
  const first = transport.request(10, { scale: 0.5, pass: "draft", interactive: true });
  const second = transport.request(20, { scale: 1, pass: "final" });
  assert.deepEqual(sent[0], { type: "frame/request", frame: 10, requestSeq: first, scale: 0.5, pass: "draft", interactive: true });
  transport.remember({ requestSeq: first, frame: 10 });
  transport.remember({ requestSeq: second, frame: 20 });
  const late = transport.take(second & 0xffff);
  assert.equal(late?.requestSeq, second, "out-of-order payload must resolve to its own metadata");
  assert.equal(transport.take(first & 0xffff)?.requestSeq, first);
  assert.equal(transport.take(999), null, "empty transport returns null");
  for (let i = 0; i < 5; i += 1) transport.remember({ serverSeq: 100 + i });
  assert.equal(transport.take(404), null, "unknown sequence must return null without dequeuing newer metadata");
  assert.equal(transport.take(102), null, "evicted entries must be dropped");
  assert.equal(transport.take(103)?.serverSeq, 103, "cap keeps only the newest entries");
  assert.equal(transport.take(104)?.serverSeq, 104);
  transport.clear();
  assert.equal(transport.take(0), null);
});

test("anime stage shows cadence, cel and phoneme readout", async () => {
  const createAnimeStageController = await loadExport<(opts: unknown) => {
    activate: (s: unknown) => void;
    renderToolbar: (el: unknown, s: unknown) => void;
    renderFrame: (s: unknown) => void;
    deactivate: () => void;
  }>("anime-stage.js", "createAnimeStageController");
  const g = globalThis as Record<string, unknown>;
  const originalDocument = g.document;
  g.document = { createElement: (tag: string) => new MockElement(tag) };
  try {
    const subpanelEl = new MockElement("section");
    subpanelEl.hidden = true;
    const toolbarEl = new MockElement("div");
    const stage = createAnimeStageController({ subpanelEl, toolbarEl });
    const state = {
      frame: 5,
      nodeMeta: {
        composition: { fps: 30 },
        anime: { cadence: 2, cel: "hero-a03", phoneme: "AA", hasCamera2d: true, hasBones: true },
      },
    };
    stage.activate(state);
    stage.renderToolbar(toolbarEl, state);
    const text = collectText(subpanelEl);
    assert.ok(text.includes("hero-a03"), "cel name must render");
    assert.ok(text.includes("AA"), "phoneme must render");
    assert.ok(text.includes("on-2s"), "cadence must render");
    assert.ok(text.includes("Camera2D Box"), "camera2d row must render");
    assert.equal(subpanelEl.hidden, false);
    const toolbarText = collectText(toolbarEl);
    assert.ok(toolbarText.includes("Onion:Off") && toolbarText.includes("Cam2D:On"));
    stage.deactivate();
    assert.equal(subpanelEl.hidden, true);
  } finally {
    g.document = originalDocument;
  }
});

test("error overlay shows category pill, code frame and copy action", async () => {
  const createErrorOverlayController = await loadExport<(opts: unknown) => {
    show: () => void;
    render: (s: unknown) => void;
  }>("error-overlay.js", "createErrorOverlayController");
  const g = globalThis as Record<string, unknown>;
  const originalDocument = g.document;
  g.document = { createElement: (tag: string) => new MockElement(tag) };
  try {
    const overlayRootEl = new MockElement("div");
    overlayRootEl.hidden = true;
    const overlay = createErrorOverlayController({ overlayRootEl, onDismiss: () => {} });
    overlay.show();
    overlay.render({
      activeOverlay: {
        code: "CC1009",
        category: "Syntax",
        source: "hmr",
        message: "Unexpected token",
        file: "src/main.ts",
        line: 3,
        column: 5,
        codeFrame: "> 3 | const x = ;\n    |         ^",
        fixHint: "Add the missing value",
        errors: [],
      },
      errors: [],
    });
    const text = collectText(overlayRootEl);
    assert.ok(text.includes("CC1009"));
    assert.ok(text.includes("Syntax"), "category pill must render");
    assert.ok(text.includes("src/main.ts:3:5"), "location must render file:line:col");
    assert.ok(text.includes("Copy Diagnostic"), "copy diagnostic action must render");
    assert.ok(text.includes("Add the missing value"));
  } finally {
    g.document = originalDocument;
  }
});
