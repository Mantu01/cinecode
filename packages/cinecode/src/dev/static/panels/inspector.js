import { clear, el, kvRow } from "./dom.js";

// Unified inspector for composition metadata, raycast hits, clips, degradations and profiler summaries
export function createInspectorController({ inspectorEl }) {
  let raycastInfo = null;
  let loupePixel = null;
  let clipsTitleEl = null;
  let clipsBodyEl = null;

  function setRaycastHit(hit) {
    raycastInfo = hit;
  }

  function setAirDocument() {
    // Note: the read-only studio has no AIR patch surface
  }

  function setLoupePixel(pixel) {
    loupePixel = pixel;
  }

  function appendCompositionSection(state) {
    const meta = state.nodeMeta;
    const sec = el("section", "inspector-section");
    sec.appendChild(el("div", "pane-title", "Target Properties"));
    if (!state.selected) {
      sec.appendChild(el("div", "kv-key", "No node selected"));
      inspectorEl.appendChild(sec);
      return;
    }
    sec.appendChild(kvRow("ID", state.selected.id));
    sec.appendChild(kvRow("Kind", state.selected.kind));
    if (meta && meta.composition) {
      const c = meta.composition;
      sec.appendChild(kvRow("Resolution", `${c.width}x${c.height}`));
      sec.appendChild(kvRow("FPS / Frames", `${c.fps} fps / ${c.frames}`));
      sec.appendChild(kvRow("Duration", `${c.duration}s`));
      sec.appendChild(kvRow("Tracks", Array.isArray(meta.tracks) ? meta.tracks.length : 0));
      sec.appendChild(kvRow("Cameras / Lights", `${Array.isArray(meta.cameras) ? meta.cameras.length : 0} / ${Array.isArray(meta.lights) ? meta.lights.length : 0}`));
      if (Array.isArray(meta.outputs) && meta.outputs.length > 0) {
        sec.appendChild(kvRow("Outputs", meta.outputs.map((o) => o.path ? `${o.path}${o.format ? ` (${o.format})` : ""}` : o.format).join(", ")));
      }
    }
    inspectorEl.appendChild(sec);
  }

  function appendRaycastSection() {
    if (!raycastInfo) return;
    const sec = el("section", "inspector-section");
    sec.appendChild(el("div", "pane-title", "3D Mesh Hit"));
    sec.appendChild(kvRow("Name", raycastInfo.name));
    sec.appendChild(kvRow("Triangles", raycastInfo.triangles));
    if (raycastInfo.bounds) {
      sec.appendChild(kvRow("Bounds Min", raycastInfo.bounds.min.map((n) => n.toFixed(2)).join(", ")));
      sec.appendChild(kvRow("Bounds Max", raycastInfo.bounds.max.map((n) => n.toFixed(2)).join(", ")));
    }
    if (raycastInfo.material) {
      const m = raycastInfo.material;
      sec.appendChild(kvRow("Metallic / Rough", `${Number(m.metallicFactor ?? 0).toFixed(2)} / ${Number(m.roughnessFactor ?? 1).toFixed(2)}`));
      if (Array.isArray(m.baseColorFactor)) {
        sec.appendChild(kvRow("BaseColor", m.baseColorFactor.slice(0, 3).map((v) => v.toFixed(2)).join(", ")));
      }
    }
    inspectorEl.appendChild(sec);
  }

  function appendLoupePixelSection() {
    if (!loupePixel) return;
    const sec = el("section", "inspector-section");
    sec.appendChild(el("div", "pane-title", "Pixel Sampler"));
    sec.appendChild(kvRow("XY", `${loupePixel.x}, ${loupePixel.y}`));
    sec.appendChild(kvRow("RGBA", `${loupePixel.r}, ${loupePixel.g}, ${loupePixel.b}, ${loupePixel.a}`));
    sec.appendChild(kvRow("Hex", loupePixel.hex));
    inspectorEl.appendChild(sec);
  }

  function fillClipsBody(state) {
    if (!clipsBodyEl) return;
    clear(clipsBodyEl);
    const meta = state.nodeMeta;
    const fps = meta?.composition?.fps || 30;
    const nowSec = (state.frame || 0) / fps;
    const activeClips = [];
    for (const track of meta?.tracks || []) {
      for (const clip of track.clips || []) {
        const end = clip.end ?? ((clip.start || 0) + (clip.duration ?? 999));
        if (nowSec >= (clip.start || 0) && nowSec <= end) activeClips.push({ track: track.name, clip });
      }
    }
    if (clipsTitleEl) clipsTitleEl.textContent = `Active Clips @ Frame ${state.frame}`;
    if (activeClips.length === 0) {
      clipsBodyEl.appendChild(el("div", "kv-key", "None at current frame"));
      return;
    }
    for (const entry of activeClips.slice(0, 6)) {
      const c = entry.clip;
      clipsBodyEl.appendChild(kvRow(`${entry.track}: ${c.name}`, c.type));
      const geom = [];
      if (c.x !== undefined || c.y !== undefined) geom.push(`pos(${c.x ?? 0},${c.y ?? 0})`);
      if (c.width !== undefined || c.height !== undefined) geom.push(`size(${c.width ?? "-"}x${c.height ?? "-"})`);
      if (c.opacity !== undefined) geom.push(`alpha=${c.opacity}`);
      if (c.blend) geom.push(`blend=${c.blend}`);
      if (geom.length > 0) clipsBodyEl.appendChild(kvRow("Props", geom.join(" ")));
      if (c.keyframesCount) clipsBodyEl.appendChild(kvRow("Keyframes", `${c.keyframesCount} curve(s)`));
      if (Array.isArray(c.effects) && c.effects.length > 0) {
        clipsBodyEl.appendChild(kvRow("Effects", c.effects.map((f) => f.name).join(", ")));
      }
    }
  }

  function appendClipsSection(state) {
    if (!state.nodeMeta || !Array.isArray(state.nodeMeta.tracks)) {
      clipsTitleEl = null;
      clipsBodyEl = null;
      return;
    }
    const sec = el("section", "inspector-section");
    clipsTitleEl = el("div", "pane-title", `Active Clips @ Frame ${state.frame}`);
    clipsBodyEl = el("div", "");
    sec.append(clipsTitleEl, clipsBodyEl);
    inspectorEl.appendChild(sec);
    fillClipsBody(state);
  }

  function appendProfilerSummary(state) {
    const last = state.profilerHistory?.[state.profilerHistory.length - 1];
    if (!last) return;
    const sec = el("section", "inspector-section");
    sec.appendChild(el("div", "pane-title", "Frame Timing"));
    sec.appendChild(kvRow("Last Frame", `F${last.frame}: ${Number(last.totalMs || 0).toFixed(1)} ms (${last.pass})`));
    const topClip = last.profile?.clips?.[0];
    if (topClip) sec.appendChild(kvRow("Heaviest Clip", `${topClip.name} (${Number(topClip.ms).toFixed(1)} ms)`));
    inspectorEl.appendChild(sec);
  }

  function appendDegradationsSection(state) {
    const list = state.nodeMeta?.degradations || [];
    if (!Array.isArray(list) || list.length === 0) return;
    const sec = el("section", "inspector-section");
    sec.appendChild(el("div", "pane-title", `Degradations (${list.length})`));
    for (const d of list.slice(0, 4)) {
      sec.appendChild(kvRow(d.code || "CC9001", `${d.what || "render"}: ${d.instead || d.reason || ""}`));
    }
    inspectorEl.appendChild(sec);
  }

  function appendSelectedComponentSection(state) {
    const comp = state.selectedComponent;
    if (!comp) return;
    const sec = el("section", "inspector-section");
    sec.appendChild(el("div", "pane-title", "Component"));
    sec.appendChild(kvRow("Name", comp.name));
    sec.appendChild(kvRow("Category", comp.category));
    sec.appendChild(kvRow("Source", comp.source));
    if (comp.file) sec.appendChild(kvRow("File", comp.file));
    inspectorEl.appendChild(sec);
  }

  function render(state) {
    clear(inspectorEl);
    appendSelectedComponentSection(state);
    appendCompositionSection(state);
    appendRaycastSection();
    appendLoupePixelSection();
    appendClipsSection(state);
    appendProfilerSummary(state);
    appendDegradationsSection(state);
  }

  // Note: frame ticks only rewrite the active clip list; no input is recreated or re-focused
  function updateFrame(state) {
    fillClipsBody(state);
  }

  return { render, updateFrame, setRaycastHit, setAirDocument, setLoupePixel };
}
