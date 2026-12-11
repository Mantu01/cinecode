import { btn, clear, el, kvRow, triggerDownload } from "./dom.js";

// DataViz schema table, playhead-interpolated values & streamed CSV/JSON dataset exports
export function createDataVizController({ subpanelEl }) {
  let active = false;

  function render(state) {
    if (!active) return;
    subpanelEl.hidden = false;
    clear(subpanelEl);

    const dvList = state.nodeMeta?.dataVizSeries || [];
    const fps = state.nodeMeta?.composition?.fps || 30;
    const nowSec = (state.frame || 0) / fps;
    const nodeId = state.selected?.id || "data";

    const bar = el("div", "chrome-group");
    bar.appendChild(el("div", "pane-title", `DataViz Studio (${dvList.length} chart${dvList.length === 1 ? "" : "s"})`));
    bar.appendChild(btn("Download CSV", "Stream download CSV dataset", () => {
      triggerDownload(`${nodeId}.csv`, `/api/studio/export/stream?target=${encodeURIComponent(nodeId)}&format=csv`);
    }, "btn-primary"));
    bar.appendChild(btn("Download JSON", "Stream download JSON dataset", () => {
      triggerDownload(`${nodeId}.json`, `/api/studio/export/stream?target=${encodeURIComponent(nodeId)}&format=json`);
    }));
    subpanelEl.appendChild(bar);

    if (dvList.length > 0) {
      for (const dv of dvList) {
        const animDur = Math.max(0.001, dv.animDuration || dv.duration || 1);
        const progress = Math.max(0, Math.min(1, (nowSec - (dv.start || 0)) / animDur));
        const unitLabel = dv.unit ? ` (${dv.unit})` : "";
        subpanelEl.appendChild(kvRow(`${dv.name} [${dv.chartType}]`, `t=${nowSec.toFixed(2)}s | reveal=${Math.round(progress * 100)}%`));

        const swatchRow = el("div", "chrome-group");
        swatchRow.appendChild(el("span", "kv-key", "Palette:"));
        for (const color of dv.palette || []) {
          const sw = el("span", "badge", color);
          sw.style.borderColor = color;
          swatchRow.appendChild(sw);
        }
        subpanelEl.appendChild(swatchRow);

        const table = el("table", "data-table");
        const thead = el("thead");
        const hr = el("tr");
        for (const col of [dv.xAxisLabel || "Label", `Target${unitLabel}`, `Live @ F${state.frame || 0}`]) {
          hr.appendChild(el("th", "", col));
        }
        thead.appendChild(hr);
        const tbody = el("tbody");
        const vals = dv.series?.[0]?.values || [];
        for (let i = 0; i < dv.labels.length; i += 1) {
          const targetVal = Number(vals[i] ?? 0);
          const liveVal = targetVal * progress;
          const tr = el("tr");
          tr.append(el("td", "", String(dv.labels[i])), el("td", "", String(targetVal)), el("td", "", liveVal.toFixed(2)));
          tbody.appendChild(tr);
        }
        table.append(thead, tbody);
        subpanelEl.appendChild(table);
      }
      return;
    }

    const rows = [];
    for (const track of state.nodeMeta?.tracks || []) {
      for (const clip of track.clips || []) {
        rows.push({
          track: track.name || track.id,
          id: clip.id || clip.name,
          type: clip.type,
          start: Number(clip.start || 0),
          duration: clip.duration !== undefined ? Number(clip.duration) : "-",
        });
      }
    }
    subpanelEl.appendChild(kvRow("Timeline Entries", rows.length));
    const table = el("table", "data-table");
    const thead = el("thead");
    const hr = el("tr");
    for (const col of ["Track", "ID", "Type", "Start(s)", "Dur(s)"]) hr.appendChild(el("th", "", col));
    thead.appendChild(hr);
    const tbody = el("tbody");
    for (const r of rows.slice(0, 50)) {
      const tr = el("tr");
      for (const val of [r.track, r.id, r.type, r.start, r.duration]) tr.appendChild(el("td", "", String(val)));
      tbody.appendChild(tr);
    }
    table.append(thead, tbody);
    subpanelEl.appendChild(table);
  }

  function activate(state) {
    active = true;
    render(state);
  }

  function deactivate() {
    active = false;
  }

  return { activate, deactivate, render };
}
