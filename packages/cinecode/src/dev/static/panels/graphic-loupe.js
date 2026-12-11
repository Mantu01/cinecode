import { btn, clear, el, kvRow, triggerDownload } from "./dom.js";

// Graphic pixel loupe, eyedropper cursor, painted-rect guides, SVG inspector & seed explorer
export function createGraphicLoupeController({
  stageEl,
  frameEl,
  loupeCanvasEl,
  subpanelEl,
  hudEl,
  onSamplePixel,
  onStepSeed,
}) {
  let active = false;
  let zoom = 1;
  let checker = false;
  let guides = false;
  let seedValue = 0;
  let svgStats = null;
  let highlightedSvgEl = null;
  let currentNodeId = null;
  let samplerCanvas = null;
  let samplerDirty = false;
  let lastFrame = 0;

  function getPaintedFrameRect() {
    const stageRect = stageEl.getBoundingClientRect();
    const imgRect = frameEl.getBoundingClientRect();
    if (!imgRect.width || !imgRect.height || !stageRect.width || !stageRect.height) return null;
    const natW = frameEl.naturalWidth || imgRect.width;
    const natH = frameEl.naturalHeight || imgRect.height;
    const boxRatio = imgRect.width / imgRect.height;
    const natRatio = natW / Math.max(1, natH);
    let contentW = imgRect.width;
    let contentH = imgRect.height;
    let offsetX = imgRect.left - stageRect.left;
    let offsetY = imgRect.top - stageRect.top;
    if (Math.abs(boxRatio - natRatio) > 0.01) {
      if (natRatio > boxRatio) {
        contentH = imgRect.width / natRatio;
        offsetY += (imgRect.height - contentH) / 2;
      } else {
        contentW = imgRect.height * natRatio;
        offsetX += (imgRect.width - contentW) / 2;
      }
    }
    return { left: imgRect.left + (offsetX - (imgRect.left - stageRect.left)), top: imgRect.top + (offsetY - (imgRect.top - stageRect.top)), offsetX, offsetY, width: contentW, height: contentH, natW, natH };
  }

  function drawOverlay() {
    const showOverlay = active && (guides || zoom >= 4 || Boolean(highlightedSvgEl));
    loupeCanvasEl.hidden = !showOverlay;
    if (!showOverlay) return;
    const w = Math.max(2, stageEl.clientWidth);
    const h = Math.max(2, stageEl.clientHeight);
    loupeCanvasEl.width = w;
    loupeCanvasEl.height = h;
    const ctx = loupeCanvasEl.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);

    const painted = getPaintedFrameRect();
    const rx = painted ? painted.offsetX : 0;
    const ry = painted ? painted.offsetY : 0;
    const rw = painted ? painted.width : w;
    const rh = painted ? painted.height : h;

    if (guides) {
      ctx.strokeStyle = "rgba(56, 189, 248, 0.55)";
      ctx.lineWidth = 1;
      for (const f of [1 / 3, 2 / 3]) {
        ctx.beginPath();
        ctx.moveTo(rx + rw * f, ry); ctx.lineTo(rx + rw * f, ry + rh);
        ctx.moveTo(rx, ry + rh * f); ctx.lineTo(rx + rw, ry + rh * f);
        ctx.stroke();
      }
      ctx.strokeStyle = "rgba(245, 181, 68, 0.55)";
      ctx.strokeRect(rx + rw * 0.05, ry + rh * 0.05, rw * 0.9, rh * 0.9);
      ctx.strokeRect(rx + rw * 0.1, ry + rh * 0.1, rw * 0.8, rh * 0.8);
    }

    if (zoom >= 4) {
      const step = Math.max(2, zoom * 2);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
      ctx.beginPath();
      for (let x = rx; x < rx + rw; x += step) { ctx.moveTo(x, ry); ctx.lineTo(x, ry + rh); }
      for (let y = ry; y < ry + rh; y += step) { ctx.moveTo(rx, y); ctx.lineTo(rx + rw, y); }
      ctx.stroke();
    }

    if (highlightedSvgEl && svgStats) {
      const vb = svgStats.viewBox;
      const sx = rw / Math.max(1, vb.width);
      const sy = rh / Math.max(1, vb.height);
      const bx = rx + (highlightedSvgEl.x - vb.x) * sx;
      const by = ry + (highlightedSvgEl.y - vb.y) * sy;
      const bw = Math.max(8, highlightedSvgEl.width * sx);
      const bh = Math.max(8, highlightedSvgEl.height * sy);
      ctx.strokeStyle = "#f5b544";
      ctx.lineWidth = 2;
      ctx.strokeRect(bx, by, bw, bh);
    }
  }

  function applyZoomCss() {
    frameEl.style.transform = `scale(${zoom})`;
    frameEl.style.imageRendering = zoom >= 2 ? "pixelated" : "auto";
    drawOverlay();
  }

  function syncLazySampler() {
    if (!samplerDirty) return;
    samplerDirty = false;
    if (!frameEl.naturalWidth || !frameEl.naturalHeight) return;
    if (!samplerCanvas) samplerCanvas = document.createElement("canvas");
    if (samplerCanvas.width !== frameEl.naturalWidth || samplerCanvas.height !== frameEl.naturalHeight) {
      samplerCanvas.width = frameEl.naturalWidth;
      samplerCanvas.height = frameEl.naturalHeight;
    }
    const ctx = samplerCanvas.getContext("2d");
    if (ctx) ctx.drawImage(frameEl, 0, 0);
  }

  const onFrameLoad = () => {
    samplerDirty = true;
    if (active && (guides || zoom >= 4 || highlightedSvgEl)) drawOverlay();
  };
  const onPointerMove = (ev) => {
    if (!active) return;
    syncLazySampler();
    if (!samplerCanvas) return;
    const painted = getPaintedFrameRect();
    if (!painted || !painted.width || !painted.height) return;
    const x = Math.max(0, Math.min(samplerCanvas.width - 1, Math.floor(((ev.clientX - painted.left) / painted.width) * samplerCanvas.width)));
    const y = Math.max(0, Math.min(samplerCanvas.height - 1, Math.floor(((ev.clientY - painted.top) / painted.height) * samplerCanvas.height)));
    const ctx = samplerCanvas.getContext("2d");
    if (!ctx) return;
    const px = ctx.getImageData(x, y, 1, 1).data;
    const hex = `#${[px[0], px[1], px[2]].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
    hudEl.hidden = false;
    hudEl.textContent = `${x},${y} rgba(${px[0]},${px[1]},${px[2]},${px[3]}) ${hex}`;
    onSamplePixel({ x, y, r: px[0], g: px[1], b: px[2], a: px[3], hex });
  };
  frameEl.addEventListener("load", onFrameLoad);
  frameEl.addEventListener("pointermove", onPointerMove);

  function parseSvgElementBounds(svgEl) {
    const tag = svgEl.tagName.toLowerCase();
    const num = (attr, fallback = 0) => {
      const v = Number(svgEl.getAttribute(attr));
      return Number.isFinite(v) ? v : fallback;
    };
    if (tag === "rect") return { tag, id: svgEl.id || tag, x: num("x"), y: num("y"), width: num("width", 32), height: num("height", 32) };
    if (tag === "circle") {
      const r = num("r", 16);
      return { tag, id: svgEl.id || tag, x: num("cx") - r, y: num("cy") - r, width: r * 2, height: r * 2 };
    }
    return { tag, id: svgEl.id || tag, x: num("x", 0), y: num("y", 0), width: num("width", 64), height: num("height", 64) };
  }

  async function inspectSvg(nodeId, frame) {
    try {
      const res = await fetch(`/api/studio/nodes/${encodeURIComponent(nodeId)}/svg?frame=${frame}`);
      if (!res.ok) { svgStats = null; return; }
      const text = await res.text();
      const doc = new DOMParser().parseFromString(text, "image/svg+xml");
      const rootSvg = doc.querySelector("svg");
      const vbParts = (rootSvg?.getAttribute("viewBox") || "0 0 100 100").trim().split(/\s+/).map(Number);
      const viewBox = { x: vbParts[0] || 0, y: vbParts[1] || 0, width: vbParts[2] || 100, height: vbParts[3] || 100 };
      const paths = doc.querySelectorAll("path").length;
      const nodes = [...doc.querySelectorAll("path, rect, circle, ellipse, text, polygon")].slice(0, 16).map(parseSvgElementBounds);
      svgStats = { bytes: new Blob([text]).size, paths, elements: doc.querySelectorAll("*").length, raw: text, viewBox, items: nodes };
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
      onStepSeed?.(seedValue);
    });
    row.append(el("span", "kv-key", "Seed"), seedInput, applySeed);
    if (svgStats && currentNodeId) {
      row.appendChild(btn("Export .SVG", "Stream download SVG vector output", () => {
        triggerDownload(`${currentNodeId}.svg`, `/api/studio/export/stream?target=${encodeURIComponent(currentNodeId)}&format=svg&frame=${lastFrame}`);
      }, "btn-primary"));
    }
    subpanelEl.appendChild(row);

    if (svgStats?.items?.length) {
      const domRow = el("div", "chrome-group");
      domRow.appendChild(el("span", "kv-key", "SVG DOM:"));
      for (const item of svgStats.items) {
        const chip = btn(`<${item.tag}>`, `${item.id} (${item.width}x${item.height})`, () => {
          highlightedSvgEl = highlightedSvgEl === item ? null : item;
          drawOverlay();
          renderSubpanel(state);
        }, highlightedSvgEl === item ? "active" : "");
        domRow.appendChild(chip);
      }
      subpanelEl.appendChild(domRow);
    }
  }

  async function activate(state, vectorFocused) {
    active = true;
    currentNodeId = state.selected ? state.selected.id : null;
    lastFrame = state.frame || 0;
    highlightedSvgEl = null;
    stageEl.classList.toggle("checker", checker);
    applyZoomCss();
    if (vectorFocused && currentNodeId) await inspectSvg(currentNodeId, lastFrame);
    else svgStats = null;
    renderSubpanel(state);
  }

  function deactivate() {
    active = false;
    highlightedSvgEl = null;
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

  function dispose() {
    frameEl.removeEventListener("load", onFrameLoad);
    frameEl.removeEventListener("pointermove", onPointerMove);
    samplerCanvas = null;
  }

  return { activate, deactivate, renderToolbar, redrawOverlay: drawOverlay, dispose };
}
