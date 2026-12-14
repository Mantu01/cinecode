import { clear, el } from "./dom.js";

const WORKSPACE_LABELS = {
  timeline: "Timeline",
  "anime-2d": "Anime Stage",
  "3d": "3D Stage",
  graphic: "Graphic / Vector",
  document: "PDF Studio",
  audio: "Audio Mixer",
  dataviz: "Data Table",
  profiler: "Profiler",
};

// Capability-driven Studio workspace tab switcher and panel router
export function createWorkspaceRouter({
  modeTabsEl,
  toolbarEl,
  subpanelEl,
  frameEl,
  emptyEl,
  inspector,
  threeStudio,
  graphicLoupe,
  pdfStudio,
  audioDaw,
  dataViz,
  profilerPanel,
  animeStage,
}) {
  function computeWorkspaceList(state) {
    const caps = state.selected?.capabilities || state.capabilities || {};
    const list = Array.isArray(caps.workspaces) && caps.workspaces.length > 0 ? [...caps.workspaces] : ["timeline"];
    if (!list.includes("profiler")) list.push("profiler");
    return list;
  }

  function renderModeTabs(state, onSelectMode) {
    if (!modeTabsEl) return;
    clear(modeTabsEl);
    for (const mode of computeWorkspaceList(state)) {
      const label = mode === "timeline" && state.nodeMeta?.isSingleStill ? "Stage" : (WORKSPACE_LABELS[mode] || mode);
      const tabBtn = el("button", `mode-tab ${state.activeWorkspace === mode ? "active" : ""}`, label);
      tabBtn.type = "button";
      tabBtn.addEventListener("click", () => onSelectMode(mode));
      modeTabsEl.appendChild(tabBtn);
    }
  }

  async function routeWorkspace(state, hasLastBlob) {
    subpanelEl.hidden = true;
    clear(toolbarEl);
    threeStudio.deactivate();
    graphicLoupe.deactivate();
    pdfStudio.deactivate();
    audioDaw.deactivate();
    dataViz.deactivate();
    profilerPanel.deactivate();
    animeStage.deactivate();
    inspector.setRaycastHit(null);
    inspector.setLoupePixel(null);
    if (!state.selected) return;

    const mode = state.activeWorkspace;
    if (hasLastBlob && mode !== "3d" && mode !== "document" && mode !== "audio") {
      frameEl.hidden = false;
      emptyEl.style.display = "none";
    }
    if (mode === "anime-2d") {
      await graphicLoupe.activate(state, false);
      animeStage.activate(state);
      animeStage.renderToolbar(toolbarEl, state);
    } else if (mode === "3d") {
      await threeStudio.activate(state.selected.id, state.frame);
      threeStudio.renderToolbar(toolbarEl, state);
    } else if (mode === "document") {
      pdfStudio.activate(state);
      pdfStudio.renderToolbar(toolbarEl, state);
    } else if (mode === "audio") {
      await audioDaw.activate(state, state.selected.kind === "audio");
    } else if (mode === "dataviz") {
      await graphicLoupe.activate(state, false);
      graphicLoupe.renderToolbar(toolbarEl, state);
      dataViz.activate(state);
    } else if (mode === "profiler") {
      await graphicLoupe.activate(state, false);
      graphicLoupe.renderToolbar(toolbarEl, state);
      profilerPanel.activate(state);
    } else {
      const hasVectorClips = (state.nodeMeta?.tracks || []).some((t) =>
        (t.clips || []).some((c) => ["svg", "path", "rect", "circle", "text"].includes(c.type)),
      );
      await graphicLoupe.activate(state, state.selected.kind === "vector" || hasVectorClips);
      graphicLoupe.renderToolbar(toolbarEl, state);
    }
  }

  return { renderModeTabs, routeWorkspace };
}
