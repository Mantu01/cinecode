import { btn, clear, el, kvRow, triggerDownload } from "./dom.js";

// Graphic pixel loupe, eyedropper cursor, overlay guides, SVG tree audit & seed explorer
export function createGraphicLoupeController({
  stageEl,
  frameEl,
  loupeCanvasEl,
  subpanelEl,
  hudEl,
  onSamplePixel,
  onSeekFrame,
}) {
  let active = false;
  let zoom = 1;
  let checker = false;
  let guides = false;
  let seedValue = 0;
  let svgStats = null;
  let currentNodeId = null;
  let samplerCanvas = null;

  function drawOverlay() {
    const showOverlay = active && (guides || zoom >= 4);
    loupeCanvasEl.hidden = !showOverlay;
    if (!showOverlay) return;
    const w = Math.max(2, stageEl.clientWidth);
    const h = Math.max(2, stageEl.clientHeight);
    loupeCanvasEl.width = w;
    loupeCanvasEl.height = h;
    const ctx = loupeCanvasEl.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);

    if (guides) {
      ctx.strokeStyle = "rgba(56, 189, 248, 0.45)";
      ctx.lineWidth = 1;
      for (const f of [1 / 3, 2 / 3]) {
        ctx.beginPath();
        ctx.moveTo(w * f, 0); ctx.lineTo(w * f, h);
        ctx.moveTo(0, h * f); ctx.lineTo(w, h * f);
        ctx.stroke();
      }
      ctx.strokeStyle = "rgba(245, 181, 68, 0.45)";
      ctx.strokeRect(w * 0.05, h * 0.05, w * 0.9, h * 0.9);
      ctx.strokeRect(w * 0.1, h * 0.1, w * 0.8, h * 0.8);
    }

    if (zoom >= 4) {
      const step = zoom * 2;
      ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
      ctx.beginPath();
      for (let x = 0; x < w; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
      for (let y = 0; y < h; y += step) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
      ctx.stroke();
    }
  }

  function applyZoomCss() {
    frameEl.style.transform = `scale(${zoom})`;
    frameEl.style.imageRendering = zoom >= 2 ? "pixelated" : "auto";
    drawOverlay();
  }

  function refreshSamplerBuffer() {
    if (!frameEl.naturalWidth || !frameEl.naturalHeight) return;
    samplerCanvas = document.createElement("canvas");
    samplerCanvas.width = frameEl.naturalWidth;
    samplerCanvas.height = frameEl.naturalHeight;
    const ctx = samplerCanvas.getContext("2d");
    if (ctx) ctx.drawImage(frameEl, 0, 0);
  }

  frameEl.addEventListener("load", refreshSamplerBuffer);
  frameEl.addEventListener("pointermove", (ev) => {
    if (!active || !samplerCanvas) return;
    const rect = frameEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.max(0, Math.min(samplerCanvas.width - 1, Math.floor(((ev.clientX - rect.left) / rect.width) * samplerCanvas.width)));
    const y = Math.max(0, Math.min(samplerCanvas.height - 1, Math.floor(((ev.clientY - rect.top) / rect.height) * samplerCanvas.height)));
    const ctx = samplerCanvas.getContext("2d");
    if (!ctx) return;
    const px = ctx.getImageData(x, y, 1, 1).data;
    const hex = `#${[px[0], px[1], px[2]].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
    hudEl.hidden = false;
    hudEl.textContent = `${x},${y} rgba(${px[0]},${px[1]},${px[2]},${px[3]}) ${hex}`;
    onSamplePixel({ x, y, r: px[0], g: px[1], b: px[2], a: px[3], hex });
  });

  async function inspectSvg(nodeId, frame) {
    try {
      const res = await fetch(`/api/studio/nodes/${encodeURIComponent(nodeId)}/svg?frame=${frame}`);
      if (!res.ok) { svgStats = null; return; }
      const text = await res.text();
      const doc = new DOMParser().parseFromString(text, "image/svg+xml");
      const paths = doc.querySelectorAll("path").length;
      const nodes = doc.querySelectorAll("*").length;
      svgStats = { bytes: new Blob([text]).size, paths, elements: nodes, raw: text };
    // Note: handled: optional SVG inspection skipped if non-composition
    } catch {
      svgStats = null;
    }
  }

  function renderSubpanel(state) {
    const showVectorSub = active && (state.selected?.kind === "vector" || svgStats !== null);
    if (!showVectorSub) return;
    subpanelEl.hidden = false;
    clear(subpanelEl);
    subpanelEl.appendChild(el("div", "pane-title", "Vector SVG & Seed Explorer"));
    if (svgStats) {
      subpanelEl.appendChild(kvRow("SVG Footprint", `${svgStats.bytes} bytes`));
      subpanelEl.appendChild(kvRow("Paths / Elements", `${svgStats.paths} / ${svgStats.elements}`));
    }
    const row = el("div", "chrome-group");
    const seedInput = el("input");
    seedInput.type = "number";
    seedInput.value = String(seedValue);
    seedInput.title = "Preview RNG seed";
    const applySeed = btn("Step Seed", "Preview next deterministic seed", () => {
      seedValue = (Number(seedInput.value) || 0) + 1;
      seedInput.value = String(seedValue);
      onSeekFrame(state.frame);
    });
    row.append(el("span", "kv-key", "Seed"), seedInput, applySeed);
    if (svgStats && currentNodeId) {
      row.appendChild(btn("Export .SVG", "Download SVG vector output", () => {
        triggerDownload(`${currentNodeId}.svg`, new Blob([svgStats.raw], { type: "image/svg+xml" }));
      }, "btn-primary"));
    }
    subpanelEl.appendChild(row);
  }

  async function activate(state, vectorFocused) {
    active = true;
    currentNodeId = state.selected ? state.selected.id : null;
    stageEl.classList.toggle("checker", checker);
    applyZoomCss();
    if (vectorFocused && currentNodeId) await inspectSvg(currentNodeId, state.frame);
    else svgStats = null;
    renderSubpanel(state);
  }

  function deactivate() {
    active = false;
    hudEl.hidden = true;
    loupeCanvasEl.hidden = true;
    stageEl.classList.remove("checker");
    frameEl.style.transform = "";
    frameEl.style.imageRendering = "auto";
  }

  function renderToolbar(toolbarEl, state) {
    clear(toolbarEl);
    const left = el("div", "toolbar-group");
    for (const [label, val] of [["Fit", 1], ["100%", 1], ["200%", 2], ["400%", 4], ["800%", 8], ["1600%", 16]]) {
      left.appendChild(btn(label, `Zoom ${label}`, () => { zoom = val; applyZoomCss(); renderToolbar(toolbarEl, state); }, zoom === val && label !== "Fit" ? "active" : ""));
    }
    left.appendChild(btn("Checker", "Toggle transparency checkerboard", () => {
      checker = !checker;
      stageEl.classList.toggle("checker", checker);
      renderToolbar(toolbarEl, state);
    }, checker ? "active" : ""));
    left.appendChild(btn("Guides", "Toggle safe margin and rule-of-thirds guides", () => {
      guides = !guides;
      drawOverlay();
      renderToolbar(toolbarEl, state);
    }, guides ? "active" : ""));
    toolbarEl.appendChild(left);
    renderSubpanel(state);
  }

  return { activate, deactivate, renderToolbar, redrawOverlay: drawOverlay };
}
