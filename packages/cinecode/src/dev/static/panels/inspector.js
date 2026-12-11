import { btn, clear, el, kvRow } from "./dom.js";

// Unified inspector for composition metadata, outputs, raycast hits, clips, degradations, profiler & dev AIR sliders
export function createInspectorController({ inspectorEl, onPatchAir, onSaveAir }) {
  let raycastInfo = null;
  let airDoc = null;
  let loupePixel = null;

  function setRaycastHit(hit) {
    raycastInfo = hit;
  }

  function setAirDocument(doc) {
    airDoc = doc;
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

  function appendClipsSection(state) {
    const meta = state.nodeMeta;
    if (!meta || !Array.isArray(meta.tracks)) return;
    const fps = meta.composition?.fps || 30;
    const nowSec = (state.frame || 0) / fps;
    const activeClips = [];
    for (const track of meta.tracks) {
      for (const clip of track.clips || []) {
        const end = clip.end ?? ((clip.start || 0) + (clip.duration ?? 999));
        if (nowSec >= (clip.start || 0) && nowSec <= end) activeClips.push({ track: track.name, clip });
      }
    }
    const sec = el("section", "inspector-section");
    sec.appendChild(el("div", "pane-title", `Active Clips @ Frame ${state.frame}`));
    if (activeClips.length === 0) {
      sec.appendChild(el("div", "kv-key", "None at current frame"));
    } else {
      for (const entry of activeClips.slice(0, 6)) {
        const c = entry.clip;
        sec.appendChild(kvRow(`${entry.track}: ${c.name}`, c.type));
        const geom = [];
        if (c.x !== undefined || c.y !== undefined) geom.push(`pos(${c.x ?? 0},${c.y ?? 0})`);
        if (c.width !== undefined || c.height !== undefined) geom.push(`size(${c.width ?? "-"}x${c.height ?? "-"})`);
        if (c.opacity !== undefined) geom.push(`alpha=${c.opacity}`);
        if (c.blend) geom.push(`blend=${c.blend}`);
        if (geom.length > 0) sec.appendChild(kvRow("Props", geom.join(" ")));
        if (c.keyframesCount) sec.appendChild(kvRow("Keyframes", `${c.keyframesCount} curve(s)`));
        if (Array.isArray(c.effects) && c.effects.length > 0) {
          sec.appendChild(kvRow("Effects", c.effects.map((f) => f.name).join(", ")));
        }
      }
    }
    inspectorEl.appendChild(sec);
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

  function appendAirSection(state) {
    if (state.readOnly || !airDoc) return;
    const sec = el("section", "inspector-section");
    sec.appendChild(el("div", "pane-title", "Live AIR Document"));
    sec.appendChild(kvRow("Name", airDoc.name || "-"));
    const fpsInput = el("input");
    fpsInput.type = "number";
    fpsInput.min = "1";
    fpsInput.max = "120";
    fpsInput.value = String(airDoc.fps || 30);
    const applyBtn = btn("Patch FPS", "Send ir/patch for AIR fps", () => {
      onPatchAir([{ op: "replace", path: "/fps", value: Number(fpsInput.value) || 30 }]);
    });
    const row = el("div", "chrome-group");
    row.append(fpsInput, applyBtn, btn("Save AIR", "Persist patched AIR to sourceDir", () => onSaveAir()));
    sec.appendChild(row);
    inspectorEl.appendChild(sec);
  }

  function render(state) {
    clear(inspectorEl);
    appendCompositionSection(state);
    appendRaycastSection();
    appendLoupePixelSection();
    appendClipsSection(state);
    appendProfilerSummary(state);
    appendDegradationsSection(state);
    appendAirSection(state);
  }

  return { render, setRaycastHit, setAirDocument, setLoupePixel };
}
