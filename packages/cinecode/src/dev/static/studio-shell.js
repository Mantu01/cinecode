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
import { createErrorOverlayController } from "./panels/error-overlay.js";
import { createProfilerController } from "./panels/profiler.js";
import { createWorkspaceRouter } from "./panels/workspace-router.js";

const FORMAT_MIME = { 1: "image/png", 2: "image/jpeg", 4: "image/webp" };
const TOKEN_KEY = "cinecode_studio_token";
const READ_ONLY_WS = new Set([
  "hello", "ping", "status:request", "select", "view:set", "view:reset",
  "camera:orbit", "camera:zoom", "camera:pan", "camera:preset", "camera:reset",
  "play", "pause", "seek", "fps", "loop", "layer:visibility", "layer:solo", "layer:mute",
  "effects", "effects:mode", "seed", "audio:bus", "preview:frame", "ir/get", "frame/request",
]);
const $ = (id) => document.getElementById(id);
const errorBannerEl = $("error-banner");
const errorBannerTextEl = $("error-banner-text");
const nodeListEl = $("node-list");
const frameEl = $("frame");
const glCanvasEl = $("gl-canvas");
const emptyEl = $("empty-state");
const subpanelEl = $("mode-subpanel");

const state = {
  mode: "preview",
  readOnly: true,
  connection: "connecting",
  hmrState: "idle",
  graphRevision: 0,
  capabilities: null,
  nodes: [],
  selected: null,
  nodeMeta: null,
  activeWorkspace: "timeline",
  frame: 0,
  playing: false,
  loop: true,
  scale: 0.5,
  effectsMode: "auto",
  pass: "draft",
  cached: false,
  renderTimeMs: null,
  layers: { hiddenTrackIds: [], soloTrackIds: [], mutedTrackIds: [] },
  activeOverlay: null,
  errors: [],
  profilerHistory: [],
};

let socket = null;
let retryTimer = null;
let reconnectAttempts = 0;
let requestSeq = 0;
let latestRequestSeqHandled = 0;
let latestServerSeqHandled = 0;
let pendingFrameMsg = null;
let objectUrl = null;
let lastBlob = null;

function getWriteToken() {
  try { return sessionStorage.getItem(TOKEN_KEY) || ""; } catch { return ""; }
}
function setWriteToken(tok) {
  try {
    sessionStorage.setItem(TOKEN_KEY, tok);
  } catch {
    // Note: handled: storage optional under strict browser privacy rules
  }
}
function nextSeq() {
  requestSeq += 1;
  return requestSeq;
}
function sendWs(message) {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  if (state.readOnly && !READ_ONLY_WS.has(message.type)) return;
  socket.send(JSON.stringify(message));
}

const errorOverlay = createErrorOverlayController({ overlayRootEl: $("error-overlay"), onDismiss: () => renderAll() });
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
  onSeek: (frame, interactive) => sendWs({ type: "seek", frame, interactive }),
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
  glCanvasEl, frameEl, emptyEl, outlinerSectionEl: $("outliner-section"), outlinerTreeEl: $("outliner-tree"), sendWs, nextSeq,
  onSelectMesh: (mesh) => { inspector.setRaycastHit(mesh); inspector.render(state); },
  onRequestExport: (fmt) => { exportModal.open(fmt); exportModal.render(state); },
});
const graphicLoupe = createGraphicLoupeController({
  stageEl: $("viewport-stage"), frameEl, loupeCanvasEl: $("loupe-canvas"), subpanelEl, hudEl: $("hud-readout"),
  onSamplePixel: (px) => { inspector.setLoupePixel(px); inspector.render(state); },
  onStepSeed: (seed) => {
    sendWs({ type: "seed", seed, interactive: false });
    sendWs({ type: "frame/request", frame: state.frame, scale: 1, pass: "final", requestSeq: nextSeq() });
  },
});
const pdfStudio = createPdfStudioController({
  loupeCanvasEl: $("loupe-canvas"), pdfGalleryEl: $("pdf-gallery"), frameEl, emptyEl, stageEl: $("viewport-stage"), subpanelEl,
  onSeekPage: (page) => {
    sendWs({ type: "seek", frame: page, interactive: false });
    sendWs({ type: "frame/request", frame: page, scale: 1, pass: "final", requestSeq: nextSeq() });
  },
});
const audioDaw = createAudioDawController({
  subpanelEl, emptyEl, frameEl, sendWs,
  onSeekFrame: (frame) => sendWs({ type: "seek", frame, interactive: false }),
});
const dataViz = createDataVizController({ subpanelEl });
const profilerPanel = createProfilerController({
  subpanelEl,
  onJumpFrame: (frame) => sendWs({ type: "seek", frame, interactive: false }),
  onClearHistory: () => { state.profilerHistory = []; profilerPanel.render(state); inspector.render(state); },
});
const workspaceRouter = createWorkspaceRouter({
  modeTabsEl: $("mode-tabs"), toolbarEl: $("viewport-toolbar"), subpanelEl, frameEl, emptyEl,
  inspector, threeStudio, graphicLoupe, pdfStudio, audioDaw, dataViz, profilerPanel,
});
const chrome = createChromeController({
  headerEl: $("studio-chrome"),
  drawerEl: $("diagnostics-drawer"),
  onSelectNode: (node) => void selectNode(node),
  onEffectsMode: (mode) => sendWs({ type: "effects:mode", mode }),
  onFinalFrame: () => sendWs({ type: "frame/request", frame: state.frame, scale: 1, pass: "final", requestSeq: nextSeq() }),
  onOpenExport: (fmt) => { exportModal.open(fmt); exportModal.render(state); },
  onOpenErrorOverlay: () => errorOverlay.reopen(state),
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
  workspaceRouter.renderModeTabs(state, (mode) => {
    state.activeWorkspace = mode;
    void workspaceRouter.routeWorkspace(state, Boolean(lastBlob)).then(renderAll);
  });
  buildSidebarNodes();
  inspector.render(state);
  timeline.render(state);
  exportModal.render(state);
  errorOverlay.render(state);
  if (state.activeWorkspace === "profiler") profilerPanel.render(state);
  else if (state.activeWorkspace === "dataviz") dataViz.render(state);
  else if (state.activeWorkspace === "audio") audioDaw.render(state);
}

async function fetchNodeMeta(nodeId) {
  try {
    const res = await fetch(`/api/studio/nodes/${encodeURIComponent(nodeId)}/meta`);
    state.nodeMeta = res.ok ? await res.json() : null;
  } catch {
    state.nodeMeta = null;
  }
}

async function selectNode(node) {
  state.selected = node;
  state.frame = 0;
  latestRequestSeqHandled = 0;
  latestServerSeqHandled = 0;
  pendingFrameMsg = null;
  frameEl.hidden = true;
  emptyEl.style.display = "block";
  state.activeWorkspace = node.primaryMode || node.capabilities?.primaryMode || (node.kind === "3d" ? "3d" : node.kind === "document" ? "document" : node.kind === "audio" ? "audio" : node.kind === "data" ? "dataviz" : "timeline");
  sendWs({ type: "select", node: node.id });
  await fetchNodeMeta(node.id);
  await workspaceRouter.routeWorkspace(state, Boolean(lastBlob));
  renderAll();
}

function handleBinaryFrame(buf) {
  const view = new DataView(buf);
  if (view.byteLength < 20) return;
  if (view.getUint8(0) !== 0x43 || view.getUint8(1) !== 0x43 || view.getUint8(2) !== 0x46 || view.getUint8(3) !== 0x52) return;
  const msg = pendingFrameMsg;
  if (!msg || !state.selected || msg.node !== state.selected.id) return;
  if (typeof msg.requestSeq === "number") {
    if (msg.requestSeq < latestRequestSeqHandled) return;
    latestRequestSeqHandled = msg.requestSeq;
  } else if (typeof msg.serverSeq === "number") {
    if (msg.serverSeq < latestServerSeqHandled) return;
    latestServerSeqHandled = msg.serverSeq;
  }

  const fmt = view.getUint8(16);
  const blob = new Blob([new Uint8Array(buf, 20)], { type: FORMAT_MIME[fmt] || "image/png" });
  lastBlob = blob;
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = URL.createObjectURL(blob);
  frameEl.src = objectUrl;
  frameEl.hidden = (state.activeWorkspace === "3d" && !threeStudio.isCpuParity()) || state.activeWorkspace === "document" || (state.activeWorkspace === "audio" && state.selected.kind === "audio");
  emptyEl.style.display = "none";

  state.frame = view.getUint32(4, false);
  state.scale = msg.scale;
  state.pass = view.getUint8(17) === 1 ? "draft" : (msg.pass || "final");
  state.cached = msg.cached === true;
  state.renderTimeMs = msg.renderTimeMs ?? null;
  state.profilerHistory.push({ frame: state.frame, totalMs: msg.renderTimeMs ?? 0, cached: state.cached, pass: state.pass, profile: msg.profile || null });
  if (state.profilerHistory.length > 120) state.profilerHistory.shift();
  if (state.activeWorkspace === "3d") void threeStudio.syncFrameState(state.selected.id, state.frame);
  renderAll();
}

function showErrorBanner(err) {
  errorBannerEl.hidden = false;
  errorBannerTextEl.textContent = `${err.code || "Error"}: ${err.message}${err.fixHint ? ` — ${err.fixHint}` : ""}`;
}

async function refreshCapabilities() {
  try {
    const res = await fetch("/api/studio/capabilities");
    if (!res.ok) return;
    const caps = await res.json();
    state.capabilities = caps;
    state.mode = caps.mode || state.mode;
    state.readOnly = caps.readOnly !== false;
    state.effectsMode = caps.effectsMode || state.effectsMode;
    state.nodes = Array.isArray(caps.nodes) ? caps.nodes : state.nodes;
  } catch {
    // Note: handled: falls back to WS welcome payload when capabilities unavailable
  }
}

function handleJsonMessage(msg) {
  if (msg.type === "welcome") {
    state.nodes = Array.isArray(msg.nodes) ? msg.nodes : state.nodes;
    state.capabilities = msg.capabilities || state.capabilities;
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
    if (typeof msg.frame === "number") state.frame = msg.frame;
    state.loop = msg.loop !== false;
    if (state.selected && state.activeWorkspace === "3d") void threeStudio.syncFrameState(state.selected.id, state.frame);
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
  } else if (msg.type === "hmr:recycled") {
    state.graphRevision = msg.swapCount ?? (state.graphRevision + 1);
  } else if (msg.type === "update" || msg.type === "reload") {
    state.hmrState = "idle";
    state.graphRevision += 1;
    state.activeOverlay = null;
    state.errors = [];
    errorBannerEl.hidden = true;
    errorOverlay.clearOverlay();
    void refreshCapabilities().then(() => {
      if (state.selected) {
        const refreshed = state.nodes.find((n) => n.id === state.selected.id) || state.nodes[0];
        if (refreshed) state.selected = refreshed;
        return fetchNodeMeta(state.selected.id).then(() => workspaceRouter.routeWorkspace(state, Boolean(lastBlob)));
      }
      return undefined;
    }).then(() => {
      renderAll();
      if (state.selected) sendWs({ type: "frame/request", frame: state.frame, requestSeq: nextSeq() });
    });
  } else if (msg.type === "error:overlay") {
    state.activeOverlay = msg;
    state.errors = Array.isArray(msg.errors) && msg.errors.length > 0 ? [...msg.errors] : [msg];
    errorOverlay.show();
    showErrorBanner(msg);
    renderAll();
  } else if (msg.type === "error" || msg.type === "hmr:error") {
    state.errors.push(msg);
    if (!state.activeOverlay) state.activeOverlay = msg;
    errorOverlay.show();
    showErrorBanner(msg);
    renderAll();
  } else if (msg.type === "error:cleared" || msg.type === "hmr:error-cleared") {
    state.activeOverlay = null;
    state.errors = [];
    errorBannerEl.hidden = true;
    errorOverlay.clearOverlay();
    renderAll();
  } else if (msg.type === "ir:state") {
    inspector.setAirDocument(msg.air);
    renderAll();
  } else if (msg.type === "export:progress" || msg.type === "export:done" || msg.type === "export:error") {
    exportModal.setExportStatus(msg.type === "export:progress" ? `Exporting ${msg.jobId}: ${msg.current}/${msg.total}` : msg.type === "export:done" ? `Export complete: ${msg.outputPath}` : `Export failed (${msg.code}): ${msg.message}`);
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
    sendWs({ type: "hello" });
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
    if (ev.data instanceof ArrayBuffer) handleBinaryFrame(ev.data);
    else {
      try {
        handleJsonMessage(JSON.parse(ev.data));
      } catch {
        // Note: handled: malformed JSON frame ignored safely
      }
    }
  });
}

$("error-dismiss").addEventListener("click", () => { errorBannerEl.hidden = true; });
window.addEventListener("resize", () => { graphicLoupe.redrawOverlay(); pdfStudio.redrawRulers(state.nodeMeta); });
window.addEventListener("keydown", (ev) => {
  if (ev.target && ["INPUT", "SELECT", "TEXTAREA"].includes(ev.target.tagName)) return;
  if (ev.code === "Space") { ev.preventDefault(); timeline.togglePlay(); }
  else if (ev.key === "ArrowLeft") timeline.stepFrame(-1);
  else if (ev.key === "ArrowRight") timeline.stepFrame(1);
  else if (ev.key.toLowerCase() === "i") { timeline.setIn(state.frame); renderAll(); }
  else if (ev.key.toLowerCase() === "o") { timeline.setOut(state.frame); renderAll(); }
  else if (state.activeWorkspace === "3d" && /^[1-9]$/.test(ev.key)) threeStudio.applyCameraPreset(Number(ev.key) - 1);
});

async function boot() {
  await refreshCapabilities();
  renderAll();
  if (state.nodes.length > 0) await selectNode(state.nodes[0]);
  connectWs();
}
void boot();
