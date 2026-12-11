import { btn, clear, el, kvRow, triggerDownload } from "./dom.js";

const UNIT_FACTORS = { pt: 1, in: 72, mm: 72 / 25.4 };
const VECTOR_CLIP_TYPES = new Set(["solid", "rect", "circle", "path", "text", "svg", "pdf", "gradient"]);

// Multi-Page PDF Studio with single/continuous/facing viewports, trim/bleed geometry & print audit
export function createPdfStudioController({ loupeCanvasEl, pdfGalleryEl, frameEl, emptyEl, stageEl, subpanelEl, onSeekPage }) {
  let active = false;
  let layoutMode = "single";
  let unit = "mm";
  let currentPage = 0;

  function drawPrintRulers(meta) {
    loupeCanvasEl.hidden = !active;
    if (!active) return;
    const w = Math.max(2, stageEl.clientWidth);
    const h = Math.max(2, stageEl.clientHeight);
    loupeCanvasEl.width = w;
    loupeCanvasEl.height = h;
    const ctx = loupeCanvasEl.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);

    const activeImg = pdfGalleryEl?.querySelector(".pdf-page-card.active img") || frameEl;
    const stageRect = stageEl.getBoundingClientRect();
    const pageRect = activeImg && !activeImg.hidden ? activeImg.getBoundingClientRect() : null;
    const bx = pageRect && pageRect.width > 0 ? pageRect.left - stageRect.left : 16;
    const by = pageRect && pageRect.height > 0 ? pageRect.top - stageRect.top : 16;
    const bw = pageRect && pageRect.width > 0 ? pageRect.width : w - 32;
    const bh = pageRect && pageRect.height > 0 ? pageRect.height : h - 32;

    const compW = meta?.composition?.width || bw;
    const compH = meta?.composition?.height || bh;
    const bleedPt = 9;
    const bleedX = (bleedPt / Math.max(1, compW)) * bw;
    const bleedY = (bleedPt / Math.max(1, compH)) * bh;

    ctx.strokeStyle = "rgba(224, 108, 117, 0.72)";
    ctx.strokeRect(bx, by, bw, bh);
    ctx.strokeStyle = "rgba(245, 181, 68, 0.72)";
    ctx.strokeRect(bx + bleedX, by + bleedY, Math.max(4, bw - bleedX * 2), Math.max(4, bh - bleedY * 2));

    const factor = UNIT_FACTORS[unit] || 1;
    const labelW = (compW / factor).toFixed(1);
    const labelH = (compH / factor).toFixed(1);
    const bleedUnit = (bleedPt / factor).toFixed(1);
    ctx.fillStyle = "#e8e6e1";
    ctx.font = "10px monospace";
    ctx.fillText(`Trim ${labelW}x${labelH}${unit} | Bleed ${bleedUnit}${unit}`, Math.max(8, bx), Math.max(12, by - 4));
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

  function renderPagesViewport(state, pages) {
    if (!pdfGalleryEl) return;
    clear(pdfGalleryEl);
    pdfGalleryEl.hidden = !active;
    pdfGalleryEl.classList.toggle("facing", layoutMode === "facing");
    if (!state.selected) return;
    frameEl.hidden = true;
    emptyEl.style.display = "none";

    const nodeId = encodeURIComponent(state.selected.id);
    const visiblePages = layoutMode === "single"
      ? [currentPage]
      : layoutMode === "facing"
        ? (currentPage === 0 ? [0] : [currentPage % 2 === 1 ? currentPage : currentPage - 1, Math.min(pages - 1, (currentPage % 2 === 1 ? currentPage : currentPage - 1) + 1)]).filter((v, i, a) => v >= 0 && v < pages && a.indexOf(v) === i)
        : Array.from({ length: Math.min(pages, 12) }, (_, i) => i);

    for (const p of visiblePages) {
      const card = el("div", `pdf-page-card ${p === currentPage ? "active" : ""}`);
      const img = el("img");
      img.alt = `PDF Page ${p + 1}`;
      img.src = `/api/studio/nodes/${nodeId}/pdf-page/${p}`;
      img.addEventListener("load", () => drawPrintRulers(state.nodeMeta));
      card.addEventListener("click", () => {
        currentPage = p;
        onSeekPage(p);
        renderSubpanel(state);
      });
      card.append(img, el("span", "kv-key", `Page ${p + 1} / ${pages}`));
      pdfGalleryEl.appendChild(card);
    }
  }

  function renderSubpanel(state) {
    if (!active) return;
    subpanelEl.hidden = false;
    clear(subpanelEl);

    const pages = Math.max(1, Math.min(50, state.nodeMeta?.pages || state.nodeMeta?.composition?.frames || 1));
    if (currentPage >= pages) currentPage = pages - 1;
    const audit = auditVectorVsRaster(state.nodeMeta);

    const wrap = el("div", "pdf-layout");
    const thumbs = el("div", "pdf-thumbs");
    thumbs.appendChild(el("div", "pane-title", `Pages (${pages})`));
    for (let p = 0; p < pages; p += 1) {
      const label = layoutMode === "facing" && p > 0 && p % 2 === 0 ? `Page ${p + 1} (R)` : `Page ${p + 1}`;
      thumbs.appendChild(btn(label, `Jump to page ${p + 1}`, () => {
        currentPage = p;
        onSeekPage(p);
        renderSubpanel(state);
      }, p === currentPage ? "active" : ""));
    }

    const details = el("div");
    details.appendChild(el("div", "pane-title", "PDF Vector Audit & Print Spec"));
    details.appendChild(kvRow("Layout Mode", layoutMode));
    details.appendChild(kvRow("Active Page", `${currentPage + 1} / ${pages}`));
    details.appendChild(kvRow("Print Audit", audit.pureVector ? "Pure Vector Ready" : `Hybrid (${audit.vectorCount}V / ${audit.rasterCount}R)`));
    if (state.nodeMeta?.composition) {
      const c = state.nodeMeta.composition;
      const factor = UNIT_FACTORS[unit] || 1;
      details.appendChild(kvRow(`Trim (${unit})`, `${(c.width / factor).toFixed(2)} x ${(c.height / factor).toFixed(2)} ${unit}`));
    }
    wrap.append(thumbs, details);
    subpanelEl.appendChild(wrap);
    renderPagesViewport(state, pages);
    drawPrintRulers(state.nodeMeta);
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
        drawPrintRulers(state.nodeMeta);
        renderToolbar(toolbarEl, state);
        renderSubpanel(state);
      }, unit === u ? "active" : ""));
    }
    const right = el("div", "toolbar-group");
    right.appendChild(btn("Export Vector PDF", "Stream download PDF document", () => {
      if (state.selected) {
        triggerDownload(`${state.selected.id}.pdf`, `/api/studio/export/stream?target=${encodeURIComponent(state.selected.id)}&format=pdf&frame=${currentPage}`);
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
    if (pdfGalleryEl) {
      pdfGalleryEl.hidden = true;
      clear(pdfGalleryEl);
    }
  }

  return { activate, deactivate, renderToolbar, renderSubpanel, redrawRulers: drawPrintRulers };
}
