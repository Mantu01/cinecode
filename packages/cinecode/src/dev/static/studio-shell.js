import { createChromeController } from "./panels/chrome.js";
import { createInspectorController } from "./panels/inspector.js";
import { createExportModalController } from "./panels/export-modal.js";
import { createTimelineNleController } from "./panels/timeline-nle.js";
import { createThreeStudioController } from "./panels/three-studio.js";
import { createGraphicLoupeController } from "./panels/graphic-loupe.js";
import { createPdfStudioController } from "./panels/pdf-studio.js";
import { createAudioDawController } from "./panels/audio-daw.js";
import { createErrorOverlayController } from "./panels/error-overlay.js";
import { createProfilerController } from "./panels/profiler.js";
import { createWorkspaceRouter } from "./panels/workspace-router.js";
import { createAnimeStageController } from "./panels/anime-stage.js";
import { createFrameTransport } from "./panels/frame-transport.js";
import { createNodeSidebar } from "./panels/node-sidebar.js";
import { createWsClient } from "./panels/ws-client.js";

const FORMAT_MIME = { 1: "image/png", 2: "image/jpeg", 4: "image/webp" };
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
  components: {},
  selected: null,
  selectedComponent: null,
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

let requestSeq = 0;
let latestRequestSeqHandled = 0;
let latestServerSeqHandled = 0;
let objectUrl = null;
let lastBlob = null;
let layoutReady = false;

function nextSeq() {
  requestSeq += 1;
  return requestSeq;
}

let wsConnected = false;

const wsClient = createWsClient({
  getReadOnly: () => state.readOnly,
  onState: (conn) => {
    state.connection = conn;
    wsConnected = conn === "connected";
    if (conn !== "connected") renderAll();
  },
  onOpen: () => {
    sendWs({ type: "hello" });
    // Note: replay selection if boot() ran while socket was still connecting
    if (state.selected) sendWs({ type: "select", node: state.selected.id });
    if (layoutReady) paintHot();
    else renderAll();
  },
  onBinary: (buf) => handleBinaryFrame(buf),
  onJson: (msg) => handleJsonMessage(msg),
});
const sendWs = (message) => wsClient.send(message);
const transport = createFrameTransport({ sendWs, nextSeq });
const requestFrame = (frame, opts) => transport.request(frame, opts);

function requestFinalFrame(targetFrame) {
  sendWs({ type: "frame/request", frame: targetFrame, scale: 1, pass: "final", requestSeq: nextSeq() });
}

const errorOverlay = createErrorOverlayController({ overlayRootEl: $("error-overlay"), onDismiss: () => renderAll() });
const exportModal = createExportModalController({ modalRootEl: $("modal-root") });
const inspector = createInspectorController({ inspectorEl: $("studio-inspector") });
const timeline = createTimelineNleController({
  dockEl: $("studio-dock"), subtitleEl: $("subtitle-overlay"), getState: () => state, sendWs,
  onSeek: (frame, interactive) => sendWs({ type: "seek", frame, interactive }),
  onRequestFrame: (frame, opts) => requestFrame(frame, opts),
  onPlayhead: () => paintHot(),
  onCaptureStill: async (action) => {
    if (action === "copy" && state.selected && navigator.clipboard && window.ClipboardItem) {
      const res = await fetch(`/api/studio/export/stream?target=${encodeURIComponent(state.selected.id)}&format=png&frame=${state.frame}`);
      if (!res.ok) return;
      const pngBlob = await res.blob();
      await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob })]).catch(() => {});
      return;
    }
    if (!lastBlob) return;
    const url = URL.createObjectURL(lastBlob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${state.selected?.id || "still"}-f${state.frame}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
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
  onStepSeed: (seed) => { sendWs({ type: "seed", seed, interactive: false }); requestFinalFrame(state.frame); },
});
const pdfStudio = createPdfStudioController({
  loupeCanvasEl: $("loupe-canvas"), pdfGalleryEl: $("pdf-gallery"), frameEl, emptyEl, stageEl: $("viewport-stage"), subpanelEl,
  onSeekPage: (page) => { sendWs({ type: "seek", frame: page, interactive: false }); requestFinalFrame(page); },
});
const audioDaw = createAudioDawController({ subpanelEl, emptyEl, frameEl, sendWs, onSeekFrame: (frame) => sendWs({ type: "seek", frame, interactive: false }) });
const animeStage = createAnimeStageController({ subpanelEl, toolbarEl: $("viewport-toolbar"), stageEl: $("viewport-stage"), frameEl, loupeCanvasEl: $("loupe-canvas"), sendWs });
const profilerPanel = createProfilerController({
  subpanelEl, onJumpFrame: (frame) => sendWs({ type: "seek", frame, interactive: false }),
  onClearHistory: () => { state.profilerHistory = []; profilerPanel.render(state); inspector.render(state); },
});
const workspaceRouter = createWorkspaceRouter({ modeTabsEl: $("mode-tabs"), toolbarEl: $("viewport-toolbar"), subpanelEl, frameEl, emptyEl, inspector, threeStudio, graphicLoupe, pdfStudio, audioDaw, profilerPanel, animeStage });
const sidebar = createNodeSidebar({
  nodeListEl,
  componentsSectionEl: $("components-section"),
  componentsListEl: $("components-list"),
  onSelectNode: (node) => { state.selectedComponent = null; void selectNode(node); },
  onSelectComponent: (entry) => {
    state.selectedComponent = entry;
    const rawId = String(entry.id || "").includes(":") ? String(entry.id).split(":").slice(1).join(":") : String(entry.id || "");
    const norm = (p) => String(p || "").replaceAll("\\", "/").replace(/^\.\//, "");
    const entryFile = norm(entry.file);
    const match = state.nodes.find((n) =>
      n.id === entry.id ||
      n.id === rawId ||
      n.name === entry.name ||
      (entryFile && (norm(n.file) === entryFile || norm(n.file).endsWith(`/${entryFile}`))),
    );
    if (match) void selectNode(match);
    else renderAll();
  },
});
const chrome = createChromeController({
  headerEl: $("studio-chrome"), drawerEl: $("diagnostics-drawer"),
  onSelectNode: (node) => void selectNode(node), onEffectsMode: (mode) => sendWs({ type: "effects:mode", mode }),
  onFinalFrame: () => requestFinalFrame(state.frame), onOpenExport: (fmt) => { exportModal.open(fmt); exportModal.render(state); },
  onOpenErrorOverlay: () => errorOverlay.reopen(state),
});

// Note: hot path for frame ticks; never rebuilds dock, header, or inspector structure
function paintHot() {
  chrome.updateHot(state);
  timeline.updateFrame(state);
  inspector.updateFrame(state);
  if (state.activeWorkspace === "profiler") profilerPanel.render(state);
  else if (state.activeWorkspace === "anime-2d") animeStage.renderFrame(state);
}

function renderAll() {
  chrome.render(state);
  workspaceRouter.renderModeTabs(state, (mode) => {
    state.activeWorkspace = mode;
    void workspaceRouter.routeWorkspace(state, Boolean(lastBlob)).then(renderAll);
  });
  sidebar.render(state);
  inspector.render(state);
  timeline.render(state);
  exportModal.render(state);
  errorOverlay.render(state);
  if (state.activeWorkspace === "profiler") profilerPanel.render(state);
  else if (state.activeWorkspace === "audio") audioDaw.render(state);
  layoutReady = true;
}

async function fetchNodeMeta(nodeId, frame = state.frame || 0) {
  try {
    const res = await fetch(`/api/studio/nodes/${encodeURIComponent(nodeId)}/meta?frame=${frame}`);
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
  transport.clear();
  frameEl.hidden = true;
  emptyEl.style.display = "block";
  state.activeWorkspace = node.primaryMode || node.capabilities?.primaryMode || (node.kind === "3d" ? "3d" : node.kind === "document" ? "document" : node.kind === "audio" ? "audio" : "timeline");
  if (wsConnected) sendWs({ type: "select", node: node.id });
  await fetchNodeMeta(node.id);
  await workspaceRouter.routeWorkspace(state, Boolean(lastBlob));
  renderAll();
}

function handleBinaryFrame(buf) {
  const view = new DataView(buf);
  if (view.byteLength < 20) return;
  if (view.getUint8(0) !== 0x43 || view.getUint8(1) !== 0x43 || view.getUint8(2) !== 0x46 || view.getUint8(3) !== 0x52) return;
  const msg = transport.take(view.getUint16(18));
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

  const decodedFrame = view.getUint32(4, false);
  if (!state.playing) {
    state.frame = decodedFrame;
  }
  state.scale = msg.scale;
  state.pass = view.getUint8(17) === 1 ? "draft" : (msg.pass || "final");
  state.cached = msg.cached === true;
  state.renderTimeMs = msg.renderTimeMs ?? null;
  state.profilerHistory.push({ frame: decodedFrame, totalMs: msg.renderTimeMs ?? 0, cached: state.cached, pass: state.pass, profile: msg.profile || null });
  if (state.profilerHistory.length > 120) state.profilerHistory.shift();
  if (state.activeWorkspace === "3d") void threeStudio.syncFrameState(state.selected.id, decodedFrame);
  else if (state.activeWorkspace === "anime-2d") animeStage.drawOverlay(state);
  timeline.notifyFrame(typeof msg.requestSeq === "number" ? msg.requestSeq : -1);
  if (layoutReady) paintHot();
  else renderAll();
}

function showErrorBanner(err) {
  errorBannerEl.hidden = false;
  errorBannerTextEl.textContent = `${err.code || "Error"}: ${err.message}${err.fixHint ? ` — ${err.fixHint}` : ""}`;
}

function clearErrorsState() {
  state.activeOverlay = null;
  state.errors = [];
  errorBannerEl.hidden = true;
  errorOverlay.clearOverlay();
}

function pushErrorState(msg, replaceAll) {
  timeline.notifyFrame(-1, msg);
  if (replaceAll) {
    state.activeOverlay = msg;
    state.errors = Array.isArray(msg.errors) && msg.errors.length > 0 ? [...msg.errors] : [msg];
  } else {
    state.errors.push(msg);
    if (!state.activeOverlay) state.activeOverlay = msg;
  }
  errorOverlay.show();
  showErrorBanner(msg);
  renderAll();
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
    const stillSelected = state.selected ? state.nodes.find((n) => n.id === state.selected.id) : null;
    if (!stillSelected && state.nodes.length > 0) void selectNode(state.nodes[0]);
    else {
      if (stillSelected) state.selected = stillSelected;
      renderAll();
    }
  } else if (msg.type === "frame") {
    transport.remember(msg);
  } else if (msg.type === "hmr:rebuilding") {
    state.hmrState = "rebuilding";
    paintHot();
  } else if (msg.type === "status") {
    state.effectsMode = msg.effectsMode || state.effectsMode;
    state.scale = msg.scale ?? state.scale;
    state.playing = Boolean(msg.playing);
    state.loop = msg.loop !== false;
    if (layoutReady) paintHot();
    else renderAll();
  } else if (msg.type === "transport:state") {
    state.playing = Boolean(msg.playing);
    if (typeof msg.frame === "number") state.frame = msg.frame;
    state.loop = msg.loop !== false;
    if (state.selected && state.activeWorkspace === "3d") void threeStudio.syncFrameState(state.selected.id, state.frame);
    if (layoutReady) paintHot();
    else renderAll();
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
    state.recycleCount = msg.swapCount ?? ((state.recycleCount || 0) + 1);
  } else if (msg.type === "update" || msg.type === "reload" || msg.type === "theme:update") {
    state.hmrState = "idle";
    state.graphRevision += 1;
    clearErrorsState();
    void Promise.all([refreshCapabilities(), refreshComponents()]).then(() => {
      if (!state.selected) return undefined;
      state.selected = state.nodes.find((n) => n.id === state.selected.id) || state.nodes[0] || state.selected;
      return fetchNodeMeta(state.selected.id).then(() => workspaceRouter.routeWorkspace(state, Boolean(lastBlob)));
    }).then(() => {
      renderAll();
      if (state.selected && msg.type === "theme:update") sendWs({ type: "frame/request", frame: state.frame, requestSeq: nextSeq() });
    });
  } else if (msg.type === "error:overlay") pushErrorState(msg, true);
  else if (msg.type === "error" || msg.type === "hmr:error") pushErrorState(msg, false);
  else if (msg.type === "error:cleared" || msg.type === "hmr:error-cleared") { clearErrorsState(); renderAll(); }
  else if (msg.type === "ir:state") renderAll();
  else if (msg.type === "export:progress" || msg.type === "export:done" || msg.type === "export:error") { exportModal.setProgress(msg); exportModal.render(state); }
}

$("error-dismiss").addEventListener("click", () => { errorBannerEl.hidden = true; });
window.addEventListener("resize", () => { graphicLoupe.redrawOverlay(); animeStage.drawOverlay(state); pdfStudio.redrawRulers(state.nodeMeta); });
window.addEventListener("keydown", (ev) => {
  if (ev.target && ["INPUT", "SELECT", "TEXTAREA"].includes(ev.target.tagName)) return;
  if (ev.code === "Space") { ev.preventDefault(); timeline.togglePlay(); }
  else if (ev.key === "ArrowLeft") { ev.preventDefault(); timeline.stepFrame(-1); }
  else if (ev.key === "ArrowRight") { ev.preventDefault(); timeline.stepFrame(1); }
  else if (ev.key.toLowerCase() === "i") { timeline.setIn(state.frame); renderAll(); }
  else if (ev.key.toLowerCase() === "o") { timeline.setOut(state.frame); renderAll(); }
  else if (state.activeWorkspace === "3d" && /^[1-9]$/.test(ev.key)) threeStudio.applyCameraPreset(Number(ev.key) - 1);
});

window.addEventListener("beforeunload", () => {
  timeline.dispose();
  threeStudio.dispose?.();
  graphicLoupe.dispose?.();
});

async function refreshComponents() {
  try {
    const res = await fetch("/api/studio/components");
    if (res.ok) state.components = await res.json();
  } catch {
    // Note: handled: components panel stays hidden when unavailable
  }
}

async function boot() {
  await Promise.all([refreshCapabilities(), refreshComponents()]);
  renderAll();
  wsClient.connect();
  if (state.nodes.length > 0 && !state.selected) await selectNode(state.nodes[0]);
}
void boot();
