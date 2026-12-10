import { btn, clear, el, kvRow, triggerDownload } from "./dom.js";

// DataViz schema table and CSV/JSON dataset export inspector
export function createDataVizController({ subpanelEl }) {
  let active = false;

  function extractSeries(meta) {
    const rows = [];
    for (const track of meta?.tracks || []) {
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
    return rows;
  }

  function render(state) {
    if (!active) return;
    subpanelEl.hidden = false;
    clear(subpanelEl);

    const rows = extractSeries(state.nodeMeta);
    const bar = el("div", "chrome-group");
    bar.appendChild(el("div", "pane-title", `DataViz & Track Table (${rows.length} entries)`));
    bar.appendChild(btn("Download CSV", "Download rows as CSV", () => {
      const header = "track,id,type,start,duration";
      const lines = rows.map((r) => [r.track, r.id, r.type, r.start, r.duration].join(","));
      triggerDownload(`${state.selected?.id || "data"}.csv`, new Blob([[header, ...lines].join("\n")], { type: "text/csv" }));
    }));
    bar.appendChild(btn("Download JSON", "Download dataset metadata JSON", () => {
      triggerDownload(`${state.selected?.id || "data"}.json`, new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" }));
    }));
    subpanelEl.appendChild(bar);

    const starts = rows.map((r) => r.start);
    const minStart = starts.length ? Math.min(...starts) : 0;
    const maxStart = starts.length ? Math.max(...starts) : 0;
    subpanelEl.appendChild(kvRow("Time Domain", `${minStart}s -> ${maxStart}s`));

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
