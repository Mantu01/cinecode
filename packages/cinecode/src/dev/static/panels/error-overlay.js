import { btn, clear, el, kvRow } from "./dom.js";

// Translucent Vite/Next-grade ErrorOverlay preserving the last good frame underneath
export function createErrorOverlayController({ overlayRootEl, onDismiss }) {
  let dismissed = false;
  let selectedIndex = 0;

  function renderCodeFrame(codeFrame) {
    const pre = el("pre", "err-codeframe");
    const lines = String(codeFrame).split(/\r?\n/);
    for (const line of lines) {
      const isActive = /^\s*>/.test(line);
      const isCaret = /^\s*\|\s*\^/.test(line);
      const cls = isActive ? "err-line err-line-active" : isCaret ? "err-line err-line-caret" : "err-line";
      pre.appendChild(el("span", cls, line));
    }
    return pre;
  }

  function render(state) {
    const overlay = state.activeOverlay;
    const entries = overlay?.errors?.length ? overlay.errors : state.errors;
    const shouldShow = !dismissed && Boolean(overlay || entries.length > 0);
    overlayRootEl.hidden = !shouldShow;
    if (!shouldShow) return;

    clear(overlayRootEl);
    const list = entries.length > 0 ? entries : [overlay];
    if (selectedIndex >= list.length) selectedIndex = 0;
    const active = list[selectedIndex] || overlay;

    const card = el("div", "err-card");
    const header = el("div", "chrome-group");
    header.appendChild(el("span", "badge err", active.code || "CC0000"));
    if (overlay?.source) header.appendChild(el("span", "badge preview", overlay.source));
    header.appendChild(el("span", "kv-key", `${list.length} diagnostic${list.length === 1 ? "" : "s"}`));
    header.appendChild(btn("Dismiss", "Dismiss overlay and view last good frame", () => {
      dismissed = true;
      overlayRootEl.hidden = true;
      onDismiss?.();
    }));
    card.appendChild(header);

    if (list.length > 1) {
      const switcher = el("div", "chrome-group");
      for (let i = 0; i < Math.min(list.length, 8); i += 1) {
        const item = list[i];
        switcher.appendChild(btn(`#${i + 1} ${item.code || "Err"}`, item.message, () => {
          selectedIndex = i;
          render(state);
        }, i === selectedIndex ? "active" : ""));
      }
      card.appendChild(switcher);
    }

    card.appendChild(el("div", "err-msg", active.message || "Unknown render or module error"));

    const file = active.file || active.location?.file;
    const line = active.line ?? active.location?.line;
    const column = active.column ?? active.location?.column;
    if (file) {
      const locText = `${file}${line !== undefined ? `:${line}` : ""}${column !== undefined ? `:${column}` : ""}`;
      const locRow = el("div", "chrome-group");
      locRow.appendChild(btn(locText, "Copy source location", () => {
        if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(locText).catch(() => {});
      }));
      card.appendChild(locRow);
    }

    if (active.codeFrame) card.appendChild(renderCodeFrame(active.codeFrame));

    if (active.fixHint) {
      card.appendChild(el("div", "err-hint", `Fix: ${active.fixHint}`));
    }
    const docsSlug = active.docs || overlay?.docs;
    if (docsSlug) card.appendChild(kvRow("Docs", docsSlug));

    const stackText = active.stack || overlay?.stack;
    if (stackText) {
      const details = el("details");
      details.appendChild(el("summary", "kv-key", "Cleaned Stack Trace"));
      details.appendChild(el("pre", "err-stack", stackText));
      card.appendChild(details);
    }

    overlayRootEl.appendChild(card);
  }

  function show() {
    dismissed = false;
    selectedIndex = 0;
  }

  function reopen(state) {
    dismissed = false;
    render(state);
  }

  function clearOverlay() {
    dismissed = false;
    selectedIndex = 0;
    overlayRootEl.hidden = true;
  }

  return { render, show, reopen, clearOverlay };
}
