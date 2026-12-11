import { btn, clear, el, triggerDownload } from "./dom.js";

const STREAM_FORMATS = [
  "png", "jpg", "webp", "avif", "svg", "pdf", "glb", "wav", "mp3", "flac", "mp4", "csv",
];
const DISK_EXPORT_FORMATS = [
  "mp4", "webm", "webm-alpha", "prores", "gif", "apng", "png", "jpg", "webp", "svg", "pdf", "wav", "glb",
];

// Export modal: streams RAM exports cleanly in read-only mode and optionally triggers disk writes in dev mode
export function createExportModalController({ modalRootEl, getWriteToken, setWriteToken }) {
  let visible = false;
  let statusText = "";
  let initialFormat = "png";

  function open(presetFormat) {
    if (presetFormat) initialFormat = presetFormat;
    visible = true;
    statusText = "";
  }

  function close() {
    visible = false;
    modalRootEl.hidden = true;
  }

  function setExportStatus(msg) {
    statusText = msg;
  }

  function render(state) {
    modalRootEl.hidden = !visible;
    if (modalRootEl.hidden) return;
    clear(modalRootEl);

    const ro = state.readOnly !== false;
    const formats = ro ? STREAM_FORMATS : [...new Set([...STREAM_FORMATS, ...DISK_EXPORT_FORMATS])];
    const card = el("div", "modal-card");
    card.appendChild(el("div", "pane-title", ro ? "Stream Download (Zero Disk Writes)" : "Export Studio Asset"));

    const fmtSelect = el("select");
    for (const fmt of formats) {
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

    let outInput = null;
    let tokInput = null;
    if (!ro) {
      outInput = el("input");
      outInput.value = `${nodeId}.${fmtSelect.value}`;
      fmtSelect.addEventListener("change", () => { outInput.value = `${nodeId}.${fmtSelect.value}`; });

      tokInput = el("input");
      tokInput.type = "password";
      tokInput.placeholder = "Paste dev X-Cinecode-Token";
      tokInput.value = getWriteToken();
      tokInput.addEventListener("input", () => setWriteToken(tokInput.value.trim()));

      addField("Disk Output Path (dev outputDir)", outInput);
      addField("Dev Write Token (X-Cinecode-Token)", tokInput);
    }

    const statusEl = el("div", "kv-key", statusText);
    card.appendChild(statusEl);

    const actions = el("div", "chrome-group");
    actions.appendChild(btn("Download Stream", "Download via GET /api/studio/export/stream (0 project writes)", () => {
      const fmt = fmtSelect.value;
      const url = `/api/studio/export/stream?target=${encodeURIComponent(nodeId)}&format=${encodeURIComponent(fmt)}&frame=${state.frame || 0}&quality=${encodeURIComponent(qualSelect.value)}`;
      triggerDownload(`${nodeId}.${fmt}`, url);
      statusEl.textContent = `Streaming ${nodeId}.${fmt} in RAM (0 project writes).`;
    }, "btn-primary"));

    if (!ro && outInput && tokInput) {
      actions.appendChild(btn("Write to outputDir", "Submit POST /api/studio/export", async () => {
        const format = fmtSelect.value;
        const token = tokInput.value.trim();
        setWriteToken(token);
        statusEl.textContent = "Submitting disk export job...";
        try {
          const res = await fetch("/api/studio/export", {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-Cinecode-Token": token },
            body: JSON.stringify({ node: nodeId, format, quality: qualSelect.value, out: outInput.value }),
          });
          const json = await res.json();
          statusEl.textContent = res.ok ? `Queued ${json.jobId} -> ${json.outputPath}` : `${json.code ?? res.status}: ${json.error}`;
        } catch (err) {
          statusEl.textContent = err instanceof Error ? err.message : String(err);
        }
      }));
    }

    actions.appendChild(btn("Close", "Close modal", () => close()));
    card.appendChild(actions);
    modalRootEl.appendChild(card);
  }

  return { open, close, setExportStatus, render };
}
