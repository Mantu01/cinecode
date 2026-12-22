import { btn, clear, el, kvRow } from "./dom.js";

// Top bar chrome and collapsible diagnostics telemetry drawer
export function createChromeController({ headerEl, drawerEl, onEffectsMode, onFinalFrame, onOpenExport, onOpenErrorOverlay }) {
  let diagOpen = false;
  let statusDotEl = null;
  let statusTextEl = null;
  let passBadgeEl = null;

  function renderDiagnostics(state) {
    drawerEl.hidden = !diagOpen;
    if (!diagOpen) return;
    clear(drawerEl);
    drawerEl.appendChild(el("div", "pane-title", "Studio Diagnostics"));
    drawerEl.appendChild(kvRow("Mode", state.readOnly ? `${state.mode} (0-write)` : state.mode));
    drawerEl.appendChild(kvRow("Connection", state.connection));
    drawerEl.appendChild(kvRow("Active Pass", `${state.pass} (${state.scale ?? "-"}x)`));
    drawerEl.appendChild(kvRow("Render Time", state.renderTimeMs !== null ? `${state.renderTimeMs} ms` : "-"));
    drawerEl.appendChild(kvRow("Cached Frame", state.cached ? "Yes" : "No"));
    drawerEl.appendChild(kvRow("Errors Logged", state.errors.length));
    for (const err of state.errors.slice(-5).reverse()) {
      const box = el("div", "inspector-section");
      box.appendChild(el("div", "", `${err.code || "CC"}: ${err.message}`));
      if (err.fixHint) box.appendChild(el("div", "kv-key", `Fix: ${err.fixHint}`));
      drawerEl.appendChild(box);
    }
  }

  function render(state) {
    clear(headerEl);
    const left = el("div", "chrome-group");
    const brand = el("span", "brand", "CINECODE");
    brand.title = "Read-only preview studio (0 project writes)";
    left.appendChild(brand);

    const hasErr = state.errors.length > 0 || Boolean(state.activeOverlay);
    statusDotEl = el("span", `dot ${hasErr ? "err" : state.hmrState === "rebuilding" ? "warn" : state.connection === "connected" ? "on" : ""}`);
    left.appendChild(statusDotEl);
    const hmrText = state.hmrState === "rebuilding" ? "Rebuilding..." : hasErr ? "Error" : state.connection;
    statusTextEl = el("span", "", hmrText);
    left.appendChild(statusTextEl);

    if (state.selected) {
      left.appendChild(el("span", "breadcrumb-sep", "/"));
      left.appendChild(el("span", "breadcrumb-target", state.selected.name));
    }

    const right = el("div", "chrome-group");
    passBadgeEl = el("span", `badge ${state.pass === "final" ? "final" : "draft"}`, `${state.pass} ${state.scale ?? "-"}x`);
    right.appendChild(passBadgeEl);

    const fxSelect = el("select");
    fxSelect.title = "Effect preview fidelity";
    for (const mode of ["auto", "full", "fast", "off"]) {
      const opt = el("option", "", `FX: ${mode}`);
      opt.value = mode;
      if (state.effectsMode === mode) opt.selected = true;
      fxSelect.appendChild(opt);
    }
    fxSelect.addEventListener("change", () => onEffectsMode(fxSelect.value));
    right.appendChild(fxSelect);

    right.appendChild(btn("1:1 Final", "Force full-resolution final pass", onFinalFrame));

    if (hasErr) {
      right.appendChild(btn(`Errors (${Math.max(1, state.errors.length)})`, "Inspect active error overlay", () => onOpenErrorOverlay?.(), "badge err"));
    }

    right.appendChild(btn(`Diag (${state.errors.length})`, "Toggle telemetry diagnostics", () => {
      diagOpen = !diagOpen;
      renderDiagnostics(state);
    }, diagOpen ? "active" : ""));

    right.appendChild(btn(state.readOnly ? "Download..." : "Export...", state.readOnly ? "Stream download artifact (0 project writes)" : "Open Studio Export modal", () => onOpenExport(), "btn-primary"));

    headerEl.append(left, right);
    renderDiagnostics(state);
  }

  // Note: hot path for frame ticks and HMR state changes; keeps the header controls stable
  function updateHot(state) {
    const hasErr = state.errors.length > 0 || Boolean(state.activeOverlay);
    if (statusDotEl) statusDotEl.className = `dot ${hasErr ? "err" : state.hmrState === "rebuilding" ? "warn" : state.connection === "connected" ? "on" : ""}`;
    if (statusTextEl) statusTextEl.textContent = state.hmrState === "rebuilding" ? "Rebuilding..." : hasErr ? "Error" : state.connection;
    if (passBadgeEl) {
      passBadgeEl.className = `badge ${state.pass === "final" ? "final" : "draft"}`;
      passBadgeEl.textContent = `${state.pass} ${state.scale ?? "-"}x`;
      passBadgeEl.title = state.cached ? "cached frame" : state.renderTimeMs !== null ? `${state.renderTimeMs} ms` : "";
    }
    if (diagOpen) renderDiagnostics(state);
  }

  return { render, updateHot };
}
