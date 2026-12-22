import { clear, el } from "./dom.js";

const COMPONENT_GROUPS = [
  ["characters", "Characters"],
  ["components", "Components"],
  ["motions", "Motions"],
  ["effects", "Effects"],
  ["audio", "Music & Audio"],
];

// Target outliner list plus categorized read-only library browser
export function createNodeSidebar({ nodeListEl, componentsSectionEl, componentsListEl, onSelectNode, onSelectComponent }) {
  let activeCat = "all";
  let query = "";
  let filterEl = null;
  let resultsEl = null;
  let latestState = null;

  function renderItems(state) {
    if (!resultsEl) return;
    clear(resultsEl);
    const comps = state.components || {};
    const tabs = el("div", "comp-tabs");
    const present = COMPONENT_GROUPS.filter(([k]) => Array.isArray(comps[k]) && comps[k].length > 0);
    if (present.length > 1) {
      for (const [key, label] of [["all", "All"], ...present]) {
        const tab = el("button", `comp-tab ${activeCat === key ? "active" : ""}`, key === "all" ? "All" : label);
        tab.type = "button";
        tab.addEventListener("click", () => { activeCat = key; renderItems(state); });
        tabs.appendChild(tab);
      }
      resultsEl.appendChild(tabs);
    }
    const q = query.trim().toLowerCase();
    for (const [key, label] of present) {
      if (activeCat !== "all" && activeCat !== key) continue;
      const items = comps[key].filter((entry) => !q || String(entry.name || entry.id).toLowerCase().includes(q) || String(entry.file || "").toLowerCase().includes(q));
      if (items.length === 0) continue;
      resultsEl.appendChild(el("div", "comp-group-title", `${label} (${items.length})`));
      for (const entry of items) {
        const active = state.selectedComponent?.id === entry.id && state.selectedComponent?.category === entry.category;
        const row = el("div", `node-item ${active ? "active" : ""}`);
        row.appendChild(el("span", "", entry.name));
        row.appendChild(el("span", "node-kind", entry.source));
        row.addEventListener("click", () => onSelectComponent?.(entry));
        resultsEl.appendChild(row);
      }
    }
  }

  function render(state) {
    latestState = state;
    if (nodeListEl) {
      clear(nodeListEl);
      for (const node of state.nodes) {
        const item = el("div", `node-item ${!state.selectedComponent && state.selected?.id === node.id ? "active" : ""}`);
        item.appendChild(el("span", "", node.name));
        item.appendChild(el("span", "node-kind", node.kind));
        item.addEventListener("click", () => onSelectNode(node));
        nodeListEl.appendChild(item);
      }
    }
    if (!componentsSectionEl || !componentsListEl) return;
    const comps = state.components || {};
    const total = COMPONENT_GROUPS.reduce((sum, [key]) => sum + (Array.isArray(comps[key]) ? comps[key].length : 0), 0);
    componentsSectionEl.hidden = total === 0;
    if (total === 0) return;
    if (!filterEl || !resultsEl || filterEl.parentNode !== componentsListEl) {
      clear(componentsListEl);
      filterEl = el("input", "comp-search");
      filterEl.type = "search";
      filterEl.placeholder = "Filter library...";
      filterEl.addEventListener("input", () => { query = filterEl.value; if (latestState) renderItems(latestState); });
      resultsEl = el("div", "");
      componentsListEl.append(filterEl, resultsEl);
    }
    filterEl.value = query;
    renderItems(state);
  }

  return { render };
}
