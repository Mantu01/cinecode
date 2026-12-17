import { clear, el } from "./dom.js";

// Target outliner list; selection is delegated so the shell keeps node switching in one place
export function createNodeSidebar({ nodeListEl, onSelectNode }) {
  function render(state) {
    if (!nodeListEl) return;
    clear(nodeListEl);
    for (const node of state.nodes) {
      const item = el("div", `node-item ${state.selected?.id === node.id ? "active" : ""}`);
      item.appendChild(el("span", "", node.name));
      item.appendChild(el("span", "node-kind", node.kind));
      item.addEventListener("click", () => onSelectNode(node));
      nodeListEl.appendChild(item);
    }
  }

  return { render };
}
