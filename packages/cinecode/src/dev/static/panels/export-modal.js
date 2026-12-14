import { btn, clear, el } from "./dom.js";

const STREAM_FORMATS = [
  "png", "jpg", "webp", "avif", "svg", "pdf", "glb", "wav", "mp3", "flac", "mp4", "csv",
];

// Export modal: every format streams from RAM over GET /api/studio/export/stream, so the project tree stays untouched
export function createExportModalController({ modalRootEl }) {
  let visible = false;
  let statusText = "";
  let initialFormat = "png";
  let progressPercent = 0;
  let activeJobId = null;
  let activeAbort = null;

  function open(presetFormat) {
    if (presetFormat) initialFormat = presetFormat;
    visible = true;
    statusText = "";
    progressPercent = 0;
  }

  function close() {
    if (activeAbort) {
      activeAbort.abort();
      activeAbort = null;
    }
    visible = false;
    modalRootEl.hidden = true;
  }

  function setExportStatus(msg) {
    statusText = msg;
  }

  function setProgress(msg) {
    if (activeJobId && msg.jobId && msg.jobId !== activeJobId) return;
    if (msg.type === "export:progress") {
      const pct = typeof msg.percent === "number"
        ? msg.percent
        : Math.round((Number(msg.current || 0) / Math.max(1, Number(msg.total || 100))) * 100);
      progressPercent = Math.max(0, Math.min(100, pct));
      statusText = `${msg.phase || "exporting"} (${msg.current}/${msg.total}) ${progressPercent}%`;
    } else if (msg.type === "export:done") {
      progressPercent = 100;
      activeJobId = null;
      statusText = `Export complete: ${msg.outputPath}`;
    } else if (msg.type === "export:error") {
      activeJobId = null;
      statusText = `Export failed (${msg.code}): ${msg.message}`;
    }
  }

  async function startStreamDownload(nodeId, fmt, quality, frame, state) {
    if (activeAbort) activeAbort.abort();
    const jobId = `studio-${Date.now().toString(36)}`;
    activeJobId = jobId;
    progressPercent = 0;
    statusText = `Starting stream ${nodeId}.${fmt}...`;
    const ac = new AbortController();
    activeAbort = ac;
    render(state);

    const url = `/api/studio/export/stream?target=${encodeURIComponent(nodeId)}&format=${encodeURIComponent(fmt)}&frame=${frame}&quality=${encodeURIComponent(quality)}&jobId=${encodeURIComponent(jobId)}`;
    try {
      const res = await fetch(url, { signal: ac.signal });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        statusText = `Export failed: ${err?.error || `HTTP ${res.status}`}`;
        return;
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = `${nodeId}.${fmt}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
      progressPercent = 100;
      statusText = `Downloaded ${nodeId}.${fmt} (${blob.size} bytes)`;
    } catch (err) {
      statusText = ac.signal.aborted ? "Export cancelled." : `Export error: ${err?.message || err}`;
    } finally {
      if (activeAbort === ac) activeAbort = null;
      activeJobId = null;
      render(state);
    }
  }

  function render(state) {
    modalRootEl.hidden = !visible;
    if (modalRootEl.hidden) return;
    clear(modalRootEl);

    const card = el("div", "modal-card");
    card.appendChild(el("div", "pane-title", "Stream Download (Zero Disk Writes)"));

    const fmtSelect = el("select");
    for (const fmt of STREAM_FORMATS) {
      const opt = el("option", "", fmt.toUpperCase());
      opt.value = fmt;
      if (fmt === initialFormat) opt.selected = true;
      fmtSelect.appendChild(opt);
    }
    const qualSelect = el("select");
    for (const q of ["draft", "preview", "medium", "high", "final"]) {
      const opt = el("option", "", q);
      opt.value = q;
      if (q === "high") opt.selected = true;
      qualSelect.appendChild(opt);
    }

    const nodeId = state.selected ? state.selected.id : "main";
    const addField = (label, ctrl) => {
      const row = el("div", "form-row");
      row.appendChild(el("span", "kv-key", label));
      row.appendChild(ctrl);
      card.appendChild(row);
    };
    addField(`Target Node: ${nodeId} (Frame ${state.frame || 0})`, el("span"));
    addField("Format", fmtSelect);
    addField("Quality", qualSelect);

    const track = el("div", "export-progress-track");
    const fill = el("div", "export-progress-fill");
    fill.style.width = `${progressPercent}%`;
    track.appendChild(fill);
    card.appendChild(track);

    const statusEl = el("div", "kv-key", statusText);
    card.appendChild(statusEl);

    const actions = el("div", "chrome-group");
    if (!activeAbort) {
      actions.appendChild(btn("Download Stream", "Download via GET /api/studio/export/stream (0 project writes)", () => {
        void startStreamDownload(nodeId, fmtSelect.value, qualSelect.value, state.frame || 0, state);
      }, "btn-primary"));
    } else {
      actions.appendChild(btn("Cancel Export", "Abort active stream export", () => {
        activeAbort?.abort();
      }));
    }

    actions.appendChild(btn("Close", "Close modal", () => close()));
    card.appendChild(actions);
    modalRootEl.appendChild(card);
  }

  return { open, close, setExportStatus, setProgress, render };
}
