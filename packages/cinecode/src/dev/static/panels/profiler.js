import { btn, clear, el, kvRow } from "./dom.js";

// Time-Travel Frame Profiler showing per-frame latency history and clip/effect breakdowns
export function createProfilerController({ subpanelEl, onJumpFrame, onClearHistory }) {
  let active = false;
  let inspectedIndex = null;

  function render(state) {
    if (!active) return;
    subpanelEl.hidden = false;
    clear(subpanelEl);

    const history = state.profilerHistory || [];
    const bar = el("div", "chrome-group");
    bar.appendChild(el("div", "pane-title", `Time-Travel Frame Profiler (${history.length} frames)`));
    bar.appendChild(btn("Clear History", "Clear sampled frames", () => {
      inspectedIndex = null;
      onClearHistory?.();
    }));
    subpanelEl.appendChild(bar);

    if (history.length === 0) {
      subpanelEl.appendChild(el("div", "kv-key", "Scrub or render a frame to collect per-clip render timings."));
      return;
    }

    const idx = inspectedIndex !== null && inspectedIndex < history.length ? inspectedIndex : history.length - 1;
    const entry = history[idx];
    const maxTotal = Math.max(1, ...history.map((h) => Number(h.totalMs || 0)));

    const histStrip = el("div", "prof-history");
    for (let i = 0; i < history.length; i += 1) {
      const h = history[i];
      const ms = Number(h.totalMs || 0);
      const cls = ms <= 16.6 ? "fast" : ms <= 33.3 ? "med" : "slow";
      const hBar = btn("", `Frame ${h.frame}: ${ms.toFixed(1)}ms (${h.pass}${h.cached ? ", cached" : ""})`, () => {
        inspectedIndex = i;
        onJumpFrame?.(h.frame);
        render(state);
      }, `prof-hbar ${cls} ${i === idx ? "active" : ""}`);
      hBar.style.height = `${Math.max(15, Math.min(100, Math.round((ms / maxTotal) * 100)))}%`;
      histStrip.appendChild(hBar);
    }
    subpanelEl.appendChild(histStrip);

    subpanelEl.appendChild(kvRow("Inspected Frame", `F${entry.frame} (${entry.pass}, ${entry.cached ? "cached" : "rendered"})`));
    subpanelEl.appendChild(kvRow("Total Render Time", `${Number(entry.totalMs || 0).toFixed(2)} ms`));

    const prof = entry.profile;
    if (!prof) {
      subpanelEl.appendChild(el("div", "kv-key", "Per-clip telemetry is available on live rendered frames."));
      return;
    }

    if (prof.postProcessingMs > 0) subpanelEl.appendChild(kvRow("Post-Processing", `${prof.postProcessingMs} ms`));
    const misses = Object.entries(prof.boundsMisses || {});
    if (misses.length > 0) {
      subpanelEl.appendChild(kvRow("Bounds Misses", misses.map(([k, v]) => `${k}: ${v}`).join(", ")));
    }

    const bars = el("div", "prof-bars");
    const denom = Math.max(0.1, prof.totalMs || entry.totalMs || 1);
    for (const clip of prof.clips || []) {
      const row = el("div", "prof-row");
      row.appendChild(el("span", "", `${clip.name} [${clip.type}]`));
      const track = el("div", "prof-track");
      const fill = el("div", "prof-fill");
      fill.style.width = `${Math.max(2, Math.min(100, (clip.ms / denom) * 100))}%`;
      track.appendChild(fill);
      row.append(track, el("span", "kv-key", `${Number(clip.ms).toFixed(2)}ms`));
      bars.appendChild(row);
    }
    for (const fx of prof.effects || []) {
      const row = el("div", "prof-row");
      row.appendChild(el("span", "kv-key", `fx: ${fx.name} (${fx.clipId || "clip"})`));
      const track = el("div", "prof-track");
      const fill = el("div", "prof-fill fx");
      fill.style.width = `${Math.max(2, Math.min(100, (fx.ms / denom) * 100))}%`;
      track.appendChild(fill);
      row.append(track, el("span", "kv-key", `${Number(fx.ms).toFixed(2)}ms`));
      bars.appendChild(row);
    }
    subpanelEl.appendChild(bars);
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
