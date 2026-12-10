import { clear, el } from "./panels/dom.js";
import { createChromeController } from "./panels/chrome.js";
import { createInspectorController } from "./panels/inspector.js";
import { createExportModalController } from "./panels/export-modal.js";
import { createTimelineNleController } from "./panels/timeline-nle.js";
import { createThreeStudioController } from "./panels/three-studio.js";
import { createGraphicLoupeController } from "./panels/graphic-loupe.js";
import { createPdfStudioController } from "./panels/pdf-studio.js";
import { createAudioDawController } from "./panels/audio-daw.js";
import { createDataVizController } from "./panels/dataviz-panel.js";

const FORMAT_MIME = { 1: "image/png", 2: "image/jpeg", 4: "image/webp" };
const TOKEN_KEY = "cinecode_studio_token";
const READ_ONLY_WS = new Set(["select", "camera:orbit", "camera:zoom", "view:reset", "ping", "frame/request"]);
const $ = (id) => document.getElementById(id);

const errorBannerEl = $("error-banner");
const errorBannerTextEl = $("error-banner-text");
const nodeListEl = $("node-list");
const toolbarEl = $("viewport-toolbar");
const stageEl = $("viewport-stage");
const frameEl = $("frame");
const glCanvasEl = $("gl-canvas");
const emptyEl = $("empty-state");
const subpanelEl = $("mode-subpanel");

const state = {
  mode: "preview",
  readOnly: true,
  connection: "connecting",
  hmrState: "idle",
  capabilities: null,
  nodes: [],
  selected: null,
  nodeMeta: null,
  frame: 0,
  playing: false,
  loop: true,
  scale: 0.5,
  effectsMode: "auto",
  pass: "draft",
  cached: false,
  renderTimeMs: null,
  layers: { hiddenTrackIds: [], soloTrackIds: [], mutedTrackIds: [] },
  errors: [],
};

let socket = null;
let retryTimer = null;
let reconnectAttempts = 0;
let requestSeq = 0;
let latestSeqHandled = 0;
let pendingFrameMsg = null;
let objectUrl = null;
let lastBlob = null;

function getWriteToken() {
  try { return sessionStorage.getItem(TOKEN_KEY) || ""; } catch { return ""; }
}

function setWriteToken(tok) {
  try {
    sessionStorage.setItem(TOKEN_KEY, tok);
  // Note: handled: storage write optional in hardened browser contexts
  } catch {
    // ignore
  }
}

function sendWs(message) {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  if (state.readOnly && !READ_ONLY_WS.has(message.type)) return;
  socket.send(JSON.stringify(message));
}

function nextSeq() {
  requestSeq += 1;
  return requestSeq;
}

const exportModal = createExportModalController({ modalRootEl: $("modal-root"), getWriteToken, setWriteToken });

const inspector = createInspectorController({
  inspectorEl: $("studio-inspector"),
  onPatchAir: (patch) => sendWs({ type: "ir/patch", patch }),
  onSaveAir: () => sendWs({ type: "ir/save", token: getWriteToken() }),
});

const timeline = createTimelineNleController({
  dockEl: $("studio-dock"),
  subtitleEl: $("subtitle-overlay"),
  getState: () => state,
  sendWs,
  onSeek: (frame, interactive) => {
    state.frame = frame;
    sendWs({ type: "seek", frame, interactive });
    renderAll();
  },
  onCaptureStill: async (action) => {
    if (!lastBlob) return;
    if (action === "copy" && navigator.clipboard && window.ClipboardItem) {
      await navigator.clipboard.write([new ClipboardItem({ [lastBlob.type || "image/png"]: lastBlob })]).catch(() => {});
      return;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(lastBlob);
    a.download = `${state.selected?.id || "still"}-f${state.frame}.png`;
    a.click();
  },
});

const threeStudio = createThreeStudioController({
  glCanvasEl,
  frameEl,
  emptyEl,
  outlinerSectionEl: $("outliner-section"),
  outlinerTreeEl: $("outliner-tree"),
  sendWs,
  onSelectMesh: (mesh) => {
    inspector.setRaycastHit(mesh);
    inspector.render(state);
  },
  onRequestExport: (fmt) => { exportModal.open(fmt); exportModal.render(state); },
});

const graphicLoupe = createGraphicLoupeController({
  stageEl,
  frameEl,
  loupeCanvasEl: $("loupe-canvas"),
  subpanelEl,
  hudEl: $("hud-readout"),
  onSamplePixel: (px) => { inspector.setLoupePixel(px); inspector.render(state); },
  onSeekFrame: (frame) => sendWs({ type: "frame/request", frame, scale: 1, pass: "final", requestSeq: nextSeq() }),
});

const pdfStudio = createPdfStudioController({
  loupeCanvasEl: $("loupe-canvas"),
  stageEl,
  subpanelEl,
  onSeekPage: (page) => sendWs({ type: "seek", frame: page, interactive: false }),
});

const audioDaw = createAudioDawController({
  subpanelEl,
  emptyEl,
  frameEl,
  sendWs,
  onOpenExport: (fmt) => { exportModal.open(fmt); exportModal.render(state); },
});

const dataViz = createDataVizController({ subpanelEl });

const chrome = createChromeController({
  headerEl: $("studio-chrome"),
  drawerEl: $("diagnostics-drawer"),
  onSelectNode: (node) => void selectNode(node),
  onEffectsMode: (mode) => sendWs({ type: "effects:mode", mode }),
  onFinalFrame: () => sendWs({ type: "frame/request", frame: state.frame, scale: 1, pass: "final", requestSeq: nextSeq() }),
  onOpenExport: (fmt) => { exportModal.open(fmt); exportModal.render(state); },
});

function buildSidebarNodes() {
  clear(nodeListEl);
  for (const node of state.nodes) {
    const item = el("div", `node-item ${state.selected?.id === node.id ? "active" : ""}`);
    item.appendChild(el("span", "", node.name));
    item.appendChild(el("span", "node-kind", node.kind));
    item.addEventListener("click", () => void selectNode(node));
    nodeListEl.appendChild(item);
  }
}

function renderAll() {
  chrome.render(state);
  buildSidebarNodes();
  inspector.render(state);
  timeline.render(state);
  exportModal.render(state);
}

async function routeWorkspaceForNode() {
  subpanelEl.hidden = true;
  clear(toolbarEl);
  threeStudio.deactivate();
  graphicLoupe.deactivate();
  pdfStudio.deactivate();
  audioDaw.deactivate();
  dataViz.deactivate();
  inspector.setRaycastHit(null);
  inspector.setLoupePixel(null);
  if (!state.selected) return;

  const kind = state.selected.kind;
  const isPdf = kind === "document" || (state.nodeMeta?.tracks || []).some((t) => (t.clips || []).some((c) => c.type === "pdf"));
  if (kind === "3d") {
    await threeStudio.activate(state.selected.id);
    threeStudio.renderToolbar(toolbarEl, state);
  } else if (isPdf) {
    pdfStudio.activate(state);
    pdfStudio.renderToolbar(toolbarEl, state);
  } else if (kind === "audio") {
    await audioDaw.activate(state, true);
  } else if (kind === "data") {
    dataViz.activate(state);
  } else {
    const hasVectorClips = (state.nodeMeta?.tracks || []).some((t) =>
      (t.clips || []).some((c) => ["svg", "path", "rect", "circle", "text"].includes(c.type)),
    );
    await graphicLoupe.activate(state, kind === "vector" || hasVectorClips);
    graphicLoupe.renderToolbar(toolbarEl, state);
  }
}

async function fetchNodeMeta(nodeId) {
  try {
    const res = await fetch(`/api/studio/nodes/${encodeURIComponent(nodeId)}/meta`);
    state.nodeMeta = res.ok ? await res.json() : null;
  // Note: handled: metadata fallback to null on network error
  } catch {
    state.nodeMeta = null;
  }
}

async function selectNode(node) {
  state.selected = node;
  state.frame = 0;
  latestSeqHandled = 0;
  pendingFrameMsg = null;
  frameEl.hidden = true;
  emptyEl.style.display = "block";
  sendWs({ type: "select", node: node.id });
  await fetchNodeMeta(node.id);
  await routeWorkspaceForNode();
  renderAll();
}

function handleBinaryFrame(buf) {
  const view = new DataView(buf);
  if (view.byteLength < 20) return;
  if (view.getUint8(0) !== 0x43 || view.getUint8(1) !== 0x43 || view.getUint8(2) !== 0x46 || view.getUint8(3) !== 0x52) return;
  const msg = pendingFrameMsg;
  if (!msg || !state.selected || msg.node !== state.selected.id) return;
  const seqLo = view.getUint16(18, false);
  const msgSeq = msg.requestSeq || seqLo;
  if (msgSeq < latestSeqHandled) return;
  latestSeqHandled = msgSeq;

  const fmt = view.getUint8(16);
  const blob = new Blob([new Uint8Array(buf, 20)], { type: FORMAT_MIME[fmt] || "image/png" });
  lastBlob = blob;
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = URL.createObjectURL(blob);
  frameEl.src = objectUrl;
  const hideForGl = state.selected.kind === "3d" && !threeStudio.isCpuParity();
  frameEl.hidden = hideForGl;
  emptyEl.style.display = "none";

  state.frame = view.getUint32(4, false);
  state.scale = msg.scale;
  state.pass = view.getUint8(17) === 1 ? "draft" : (msg.pass || "final");
  state.cached = msg.cached === true;
  state.renderTimeMs = msg.renderTimeMs ?? null;
  renderAll();
}

function showErrorBanner(err) {
  errorBannerEl.hidden = false;
  errorBannerTextEl.textContent = `${err.code || "Error"}: ${err.message}${err.fixHint ? ` — ${err.fixHint}` : ""}`;
}

function handleJsonMessage(msg) {
  if (msg.type === "welcome") {
    state.nodes = Array.isArray(msg.nodes) ? msg.nodes : state.nodes;
    if (!state.selected && state.nodes.length > 0) void selectNode(state.nodes[0]);
    else renderAll();
  } else if (msg.type === "frame") {
    pendingFrameMsg = msg;
  } else if (msg.type === "status") {
    state.effectsMode = msg.effectsMode || state.effectsMode;
    state.scale = msg.scale ?? state.scale;
    state.playing = Boolean(msg.playing);
    state.loop = msg.loop !== false;
    renderAll();
  } else if (msg.type === "transport:state") {
    state.playing = Boolean(msg.playing);
    state.frame = msg.frame ?? state.frame;
    state.loop = msg.loop !== false;
    renderAll();
  } else if (msg.type === "layers:state") {
    state.layers = msg;
    renderAll();
  } else if (msg.type === "effects:ack") {
    state.effectsMode = msg.mode;
    renderAll();
  } else if (msg.type === "audio:info") {
    void audioDaw.activate(state, true);
    renderAll();
  } else if (msg.type === "update" || msg.type === "reload") {
    state.hmrState = "idle";
    errorBannerEl.hidden = true;
    if (state.selected) {
      void fetchNodeMeta(state.selected.id).then(() => routeWorkspaceForNode()).then(renderAll);
      sendWs({ type: "frame/request", frame: state.frame, requestSeq: nextSeq() });
    }
  } else if (msg.type === "hmr:error" || msg.type === "error") {
    state.errors.push(msg);
    showErrorBanner(msg);
    renderAll();
  } else if (msg.type === "hmr:error-cleared") {
    errorBannerEl.hidden = true;
  } else if (msg.type === "ir:state") {
    inspector.setAirDocument(msg.air);
    renderAll();
  } else if (msg.type === "export:progress") {
    exportModal.setExportStatus(`Exporting ${msg.jobId}: ${msg.current}/${msg.total}`);
    exportModal.render(state);
  } else if (msg.type === "export:done") {
    exportModal.setExportStatus(`Export complete: ${msg.outputPath}`);
    exportModal.render(state);
  } else if (msg.type === "export:error") {
    exportModal.setExportStatus(`Export failed (${msg.code}): ${msg.message}`);
    exportModal.render(state);
  }
}

function connectWs() {
  if (retryTimer) clearTimeout(retryTimer);
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
  ws.binaryType = "arraybuffer";
  socket = ws;
  ws.addEventListener("open", () => {
    reconnectAttempts = 0;
    state.connection = "connected";
    if (!state.readOnly) sendWs({ type: "ir/get" });
    renderAll();
  });
  ws.addEventListener("close", () => {
    if (socket !== ws) return;
    socket = null;
    const delay = Math.min(20000, 400 * Math.pow(2, reconnectAttempts));
    reconnectAttempts += 1;
    state.connection = `reconnecting (${reconnectAttempts})`;
    retryTimer = setTimeout(connectWs, delay);
    renderAll();
  });
  ws.addEventListener("message", (ev) => {
    if (ev.data instanceof ArrayBuffer) {
      handleBinaryFrame(ev.data);
    } else {
      try {
        handleJsonMessage(JSON.parse(ev.data));
      // Note: handled: malformed JSON frame ignored safely
      } catch {
        // ignore
      }
    }
  });
}

$("error-dismiss").addEventListener("click", () => { errorBannerEl.hidden = true; });
window.addEventListener("resize", () => graphicLoupe.redrawOverlay());
window.addEventListener("keydown", (ev) => {
  if (ev.target && ["INPUT", "SELECT", "TEXTAREA"].includes(ev.target.tagName)) return;
  if (ev.code === "Space") { ev.preventDefault(); timeline.togglePlay(); }
  else if (ev.key === "ArrowLeft") timeline.stepFrame(-1);
  else if (ev.key === "ArrowRight") timeline.stepFrame(1);
  else if (ev.key.toLowerCase() === "i") { timeline.setIn(state.frame); renderAll(); }
  else if (ev.key.toLowerCase() === "o") { timeline.setOut(state.frame); renderAll(); }
  else if (state.selected?.kind === "3d" && /^[1-9]$/.test(ev.key)) threeStudio.applyCameraPreset(Number(ev.key) - 1);
});

async function boot() {
  try {
    const res = await fetch("/api/studio/capabilities");
    if (res.ok) {
      const caps = await res.json();
      state.capabilities = caps;
      state.mode = caps.mode || "preview";
      state.readOnly = caps.readOnly !== false;
      state.effectsMode = caps.effectsMode || "auto";
      state.nodes = Array.isArray(caps.nodes) ? caps.nodes : [];
    }
  // Note: handled: falls back to WS welcome payload if capabilities endpoint unavailable
  } catch {
    // ignore
  }
  renderAll();
  if (state.nodes.length > 0) await selectNode(state.nodes[0]);
  connectWs();
}

void boot();
