import { btn, clear, el, kvRow } from "./dom.js";

// Anime stage overlay: server-synced held-frame cadence (1s/2s/3s), onion skinning, and 2D bone/camera vector gizmos
export function createAnimeStageController({ subpanelEl, toolbarEl, stageEl, frameEl, loupeCanvasEl, sendWs }) {
  let active = false;
  let onionSkin = false;
  let gizmos = true;
  let cameraBox = true;
  let cadence = 1;
  let lastState = { nodeMeta: null, frame: 0 };
  let heldFrameValueEl = null;
  let renderedForNode = null;

  function syncCadence(state) {
    const metaCadence = state.nodeMeta?.anime?.cadence;
    if (typeof metaCadence === "number" && metaCadence > 0) cadence = metaCadence;
  }

  function paintedRect() {
    if (!stageEl || !frameEl) return null;
    const stageRect = stageEl.getBoundingClientRect();
    const imgRect = frameEl.getBoundingClientRect();
    if (!imgRect.width || !imgRect.height || !stageRect.width || !stageRect.height) return null;
    const natW = frameEl.naturalWidth || imgRect.width;
    const natH = frameEl.naturalHeight || imgRect.height;
    const boxRatio = imgRect.width / imgRect.height;
    const natRatio = natW / Math.max(1, natH);
    let w = imgRect.width;
    let h = imgRect.height;
    let ox = imgRect.left - stageRect.left;
    let oy = imgRect.top - stageRect.top;
    if (Math.abs(boxRatio - natRatio) > 0.01) {
      if (natRatio > boxRatio) {
        h = imgRect.width / natRatio;
        oy += (imgRect.height - h) / 2;
      } else {
        w = imgRect.height * natRatio;
        ox += (imgRect.width - w) / 2;
      }
    }
    return { ox, oy, w, h };
  }

  function drawOverlay(state = lastState) {
    lastState = state;
    if (!loupeCanvasEl || !stageEl) return;
    const anime = state.nodeMeta?.anime || null;
    const shouldDraw = active && anime && ((gizmos && ((anime.bounds?.length || 0) > 0 || (anime.bones?.length || 0) > 0)) || (cameraBox && (anime.cameraBoxes?.length || 0) > 0));
    loupeCanvasEl.hidden = !shouldDraw;
    if (!shouldDraw) return;
    const sw = Math.max(2, stageEl.clientWidth);
    const sh = Math.max(2, stageEl.clientHeight);
    loupeCanvasEl.width = sw;
    loupeCanvasEl.height = sh;
    const ctx = loupeCanvasEl.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, sw, sh);

    const painted = paintedRect() || { ox: 0, oy: 0, w: sw, h: sh };
    const sx = painted.w / Math.max(1, anime.compWidth || 1920);
    const sy = painted.h / Math.max(1, anime.compHeight || 1080);

    if (gizmos) {
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 1;
      for (const b of anime.bounds || []) {
        ctx.strokeRect(painted.ox + b.x * sx, painted.oy + b.y * sy, b.width * sx, b.height * sy);
        ctx.fillStyle = "#f5b544";
        ctx.fillRect(painted.ox + b.pivotX * sx - 3, painted.oy + b.pivotY * sy - 3, 6, 6);
      }
      ctx.strokeStyle = "#2ecc71";
      ctx.lineWidth = 1.5;
      for (const bone of anime.bones || []) {
        ctx.beginPath();
        ctx.moveTo(painted.ox + bone.x1 * sx, painted.oy + bone.y1 * sy);
        ctx.lineTo(painted.ox + bone.x2 * sx, painted.oy + bone.y2 * sy);
        ctx.stroke();
        ctx.fillStyle = "#2ecc71";
        ctx.fillRect(painted.ox + bone.x1 * sx - 3, painted.oy + bone.y1 * sy - 3, 6, 6);
      }
    }

    if (cameraBox) {
      ctx.strokeStyle = "#f5b544";
      ctx.lineWidth = 1.5;
      for (const cam of anime.cameraBoxes || []) {
        ctx.strokeRect(painted.ox + cam.x * sx, painted.oy + cam.y * sy, cam.width * sx, cam.height * sy);
      }
    }
  }

  function setCadence(next) {
    cadence = next;
    sendWs?.({ type: "cadence:set", cadence: next });
    renderToolbar(toolbarEl, lastState);
    render(lastState);
  }

  function toggleOnionSkin(state) {
    onionSkin = !onionSkin;
    sendWs?.({ type: "onion:set", enabled: onionSkin, prevFrames: 1, nextFrames: 1, opacity: 0.35 });
    renderToolbar(toolbarEl, state);
    render(state);
  }

  function renderToolbar(targetEl, state) {
    lastState = state;
    if (!targetEl) return;
    clear(targetEl);
    syncCadence(state);
    const group = el("div", "chrome-group");
    group.appendChild(el("span", "kv-key", "Cadence"));
    for (const n of [1, 2, 3]) {
      group.appendChild(btn(`${n}s`, `Hold drawings on ${n}s`, () => setCadence(n), cadence === n ? "active" : ""));
    }
    group.appendChild(btn(onionSkin ? "Onion:On" : "Onion:Off", "Toggle server-composited onion skinning", () => toggleOnionSkin(state), onionSkin ? "active" : ""));
    const anime = state.nodeMeta?.anime || {};
    if (anime.hasBones || (anime.bounds?.length || 0) > 0) {
      group.appendChild(btn(gizmos ? "Gizmos:On" : "Gizmos:Off", "Toggle clip bounds, pivot, and bone gizmos", () => {
        gizmos = !gizmos;
        drawOverlay(state);
        renderToolbar(toolbarEl, state);
        render(state);
      }, gizmos ? "active" : ""));
    }
    if (anime.hasCamera2d || (anime.cameraBoxes?.length || 0) > 0) {
      group.appendChild(btn(cameraBox ? "Cam2D:On" : "Cam2D:Off", "Toggle 2D camera frustum box", () => {
        cameraBox = !cameraBox;
        drawOverlay(state);
        renderToolbar(toolbarEl, state);
        render(state);
      }, cameraBox ? "active" : ""));
    }
    targetEl.appendChild(group);
  }

  function render(state) {
    lastState = state;
    if (!subpanelEl) return;
    const anime = state.nodeMeta?.anime || null;
    subpanelEl.hidden = false;
    clear(subpanelEl);
    const sec = el("section", "inspector-section");
    sec.appendChild(el("div", "pane-title", "Anime Stage"));
    if (!anime) {
      sec.appendChild(el("div", "kv-key", "No 2D animation data for this target"));
      subpanelEl.appendChild(sec);
      return;
    }
    sec.appendChild(kvRow("Cadence", `on-${cadence}s`));
    sec.appendChild(kvRow("Cel / Drawing", anime.cel || "none"));
    sec.appendChild(kvRow("Phoneme", anime.phoneme || "silent"));
    sec.appendChild(kvRow("Onion Skin", onionSkin ? "on (prev/next)" : "off"));
    sec.appendChild(kvRow("Pivot / Bones", anime.hasBones ? `${anime.bones?.length || 0} bone(s)` : `${anime.bounds?.length || 0} bound(s)`));
    sec.appendChild(kvRow("Camera2D Box", anime.hasCamera2d ? (cameraBox ? "on" : "off") : "none"));
    const fps = state.nodeMeta?.composition?.fps || 30;
    const heldRow = kvRow("Held Frame", `${Math.floor((state.frame || 0) / cadence) * cadence} @ ${fps} fps`);
    heldFrameValueEl = heldRow.children[1] || null;
    sec.appendChild(heldRow);
    renderedForNode = state.selected?.id ?? null;
    subpanelEl.appendChild(sec);
    drawOverlay(state);
  }

  function renderFrame(state) {
    lastState = state;
    if (!subpanelEl || subpanelEl.hidden) return;
    if ((state.selected?.id ?? null) !== renderedForNode || !heldFrameValueEl) {
      render(state);
      return;
    }
    const fps = state.nodeMeta?.composition?.fps || 30;
    heldFrameValueEl.textContent = `${Math.floor((state.frame || 0) / cadence) * cadence} @ ${fps} fps`;
  }

  function activate(state) {
    active = true;
    syncCadence(state);
    render(state);
  }

  function deactivate() {
    active = false;
    if (loupeCanvasEl && stageEl) {
      const ctx = loupeCanvasEl.getContext("2d");
      ctx?.clearRect(0, 0, loupeCanvasEl.width, loupeCanvasEl.height);
    }
    if (!subpanelEl) return;
    subpanelEl.hidden = true;
    clear(subpanelEl);
  }

  return { activate, render, renderFrame, renderToolbar, drawOverlay, deactivate };
}
