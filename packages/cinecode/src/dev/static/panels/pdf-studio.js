import { btn, clear, el, kvRow, triggerDownload } from "./dom.js";

const UNIT_FACTORS = { pt: 1, in: 72, mm: 72 / 25.4 };
const VECTOR_CLIP_TYPES = new Set(["solid", "rect", "circle", "path", "text", "svg", "pdf", "gradient"]);

// Document & Multi-Page PDF Studio with thumbnail strip, vector audit & print units
export function createPdfStudioController({ loupeCanvasEl, stageEl, subpanelEl, onSeekPage }) {
  let active = false;
  let layoutMode = "single";
  let unit = "mm";
  let currentPage = 0;

  function drawPrintRulers() {
    loupeCanvasEl.hidden = !active;
    if (!active) return;
    const w = Math.max(2, stageEl.clientWidth);
    const h = Math.max(2, stageEl.clientHeight);
    loupeCanvasEl.width = w;
    loupeCanvasEl.height = h;
    const ctx = loupeCanvasEl.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(245, 181, 68, 0.5)";
    ctx.strokeRect(24, 24, w - 48, h - 48);
    ctx.strokeStyle = "rgba(224, 108, 117, 0.5)";
    ctx.strokeRect(12, 12, w - 24, h - 24);
    ctx.fillStyle = "#e8e6e1";
    ctx.font = "10px monospace";
    const factor = UNIT_FACTORS[unit] || 1;
    const labelW = (w / factor).toFixed(1);
    const labelH = (h / factor).toFixed(1);
    ctx.fillText(`Bleed/Crop (${unit}) ${labelW} x ${labelH}`, 16, 10);
  }

  function auditVectorVsRaster(meta) {
    const tracks = meta?.tracks || [];
    let vectorCount = 0;
    let rasterCount = 0;
    for (const t of tracks) {
      for (const c of t.clips || []) {
        if (VECTOR_CLIP_TYPES.has(c.type)) vectorCount += 1;
        else rasterCount += 1;
      }
    }
    return { vectorCount, rasterCount, pureVector: rasterCount === 0 && vectorCount > 0 };
  }

  function renderSubpanel(state) {
    if (!active) return;
    subpanelEl.hidden = false;
    clear(subpanelEl);

    const pages = Math.max(1, Math.min(50, state.nodeMeta?.composition?.frames || 1));
    const audit = auditVectorVsRaster(state.nodeMeta);

    const wrap = el("div", "pdf-layout");
    const thumbs = el("div", "pdf-thumbs");
    thumbs.appendChild(el("div", "pane-title", `Pages (${pages})`));
    for (let p = 0; p < pages; p += 1) {
      const label = layoutMode === "facing" && p % 2 === 1 ? `Page ${p + 1} (R)` : `Page ${p + 1}`;
      thumbs.appendChild(btn(label, `Jump to page ${p + 1}`, () => {
        currentPage = p;
        onSeekPage(p);
        renderSubpanel(state);
      }, p === currentPage ? "active" : ""));
    }

    const details = el("div");
    details.appendChild(el("div", "pane-title", "PDF Vector Audit & Print Spec"));
    details.appendChild(kvRow("Layout Mode", layoutMode));
    details.appendChild(kvRow("Print Audit", audit.pureVector ? "Pure Vector Ready" : `Hybrid (${audit.vectorCount}V / ${audit.rasterCount}R)`));
    if (state.nodeMeta?.composition) {
      const c = state.nodeMeta.composition;
      const factor = UNIT_FACTORS[unit] || 1;
      details.appendChild(kvRow(`Page Size (${unit})`, `${(c.width / factor).toFixed(2)} x ${(c.height / factor).toFixed(2)} ${unit}`));
    }
    wrap.append(thumbs, details);
    subpanelEl.appendChild(wrap);
    drawPrintRulers();
  }

  function renderToolbar(toolbarEl, state) {
    clear(toolbarEl);
    const left = el("div", "toolbar-group");
    for (const m of ["single", "continuous", "facing"]) {
      left.appendChild(btn(`View: ${m}`, `Set PDF ${m} layout`, () => {
        layoutMode = m;
        renderToolbar(toolbarEl, state);
        renderSubpanel(state);
      }, layoutMode === m ? "active" : ""));
    }
    for (const u of ["mm", "in", "pt"]) {
      left.appendChild(btn(u, `Measure in ${u}`, () => {
        unit = u;
        drawPrintRulers();
        renderToolbar(toolbarEl, state);
        renderSubpanel(state);
      }, unit === u ? "active" : ""));
    }
    const right = el("div", "toolbar-group");
    right.appendChild(btn("Export Vector PDF", "Download PDF frame/document", () => {
      if (state.selected) {
        triggerDownload(`${state.selected.id}.pdf`, `/api/studio/nodes/${encodeURIComponent(state.selected.id)}/pdf?frame=${currentPage}`);
      }
    }, "btn-primary"));
    toolbarEl.append(left, right);
  }

  function activate(state) {
    active = true;
    currentPage = state.frame || 0;
    renderSubpanel(state);
  }

  function deactivate() {
    active = false;
    loupeCanvasEl.hidden = true;
  }

  return { activate, deactivate, renderToolbar, renderSubpanel };
}
