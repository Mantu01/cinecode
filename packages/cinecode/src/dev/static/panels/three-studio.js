import { btn, clear, el, triggerDownload } from "./dom.js";
import { exportMeshesToObj, parseGlbBuffer } from "./glb-loader.js";
import { createPbrProgram, LIGHTING_PRESETS, mat4Invert, mat4LookAt, mat4Multiply, mat4Perspective, rayIntersectsAabb, unprojectRay } from "./pbr-shaders.js";

// Interactive WebGL2 3D PBR Studio with zero-leak VAO disposal, frame-synced transforms & CPU parity toggle
export function createThreeStudioController({
  glCanvasEl,
  frameEl,
  emptyEl,
  outlinerSectionEl,
  outlinerTreeEl,
  sendWs,
  nextSeq,
  onSelectMesh,
  onRequestExport,
}) {
  let active = false;
  let parityMode = "gpu";
  let presetName = "Studio";
  let wireframe = false;
  let glass = false;
  let orbit = { theta: 0.65, phi: 0.35 };
  let pan = { x: 0, y: 0 };
  let zoom = 5.2;
  let scene = { items: [], cameras: [] };
  let sceneCameras = [];
  let selectedCameraId = "";
  let selectedItemId = null;
  let currentNodeId = null;
  let gl = null;
  let prog = null;
  let buffers = [];
  let rafId = null;
  let cameraSendTimer = null;
  let stateFetchInFlight = false;
  let pendingSyncFrame = null;
  let loadError = null;

  function initGl() {
    if (gl) return true;
    gl = glCanvasEl.getContext("webgl2", { antialias: true, preserveDrawingBuffer: true });
    if (!gl) return false;
    prog = createPbrProgram(gl);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    return true;
  }

  function clearBuffers() {
    if (gl) {
      for (const entry of buffers) {
        if (entry.vao) gl.deleteVertexArray(entry.vao);
        if (entry.posBuf) gl.deleteBuffer(entry.posBuf);
        if (entry.normBuf) gl.deleteBuffer(entry.normBuf);
        if (entry.idxBuf) gl.deleteBuffer(entry.idxBuf);
      }
    }
    buffers = [];
  }

  function uploadBuffers() {
    if (!gl) return;
    clearBuffers();
    buffers = scene.items.map((item) => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const posBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
      gl.bufferData(gl.ARRAY_BUFFER, item.positions, gl.STATIC_DRAW);
      const posLoc = gl.getAttribLocation(prog, "aPosition");
      if (posLoc >= 0) {
        gl.enableVertexAttribArray(posLoc);
        gl.vertexAttribPointer(posLoc, 3, gl.FLOAT, false, 0, 0);
      }

      const normBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, normBuf);
      gl.bufferData(gl.ARRAY_BUFFER, item.normals, gl.STATIC_DRAW);
      const normLoc = gl.getAttribLocation(prog, "aNormal");
      if (normLoc >= 0) {
        gl.enableVertexAttribArray(normLoc);
        gl.vertexAttribPointer(normLoc, 3, gl.FLOAT, false, 0, 0);
      }
      const idxBuf = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, item.indices, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      return { item, vao, posBuf, normBuf, idxBuf, count: item.indices.length };
    });
  }

  function cameraEye() {
    const cp = Math.cos(orbit.phi);
    return [pan.x + zoom * cp * Math.sin(orbit.theta), pan.y + zoom * Math.sin(orbit.phi), zoom * cp * Math.cos(orbit.theta)];
  }

  function computeViewProj() {
    const w = Math.max(2, glCanvasEl.clientWidth || 640);
    const h = Math.max(2, glCanvasEl.clientHeight || 360);
    const eye = cameraEye();
    const target = [pan.x, pan.y, 0];
    return { w, h, eye, viewProj: mat4Multiply(mat4Perspective(0.78, w / h, 0.05, 500), mat4LookAt(eye, target, [0, 1, 0])) };
  }

  function drawFrame() {
    if (!active || parityMode !== "gpu" || !gl || !prog) return;
    const { w, h, eye, viewProj } = computeViewProj();
    if (glCanvasEl.width !== w || glCanvasEl.height !== h) { glCanvasEl.width = w; glCanvasEl.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.04, 0.05, 0.07, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(prog);

    const preset = LIGHTING_PRESETS[presetName] || LIGHTING_PRESETS.Studio;
    gl.uniformMatrix4fv(gl.getUniformLocation(prog, "uViewProj"), false, viewProj);
    gl.uniform3fv(gl.getUniformLocation(prog, "uCamPos"), eye);
    gl.uniform3fv(gl.getUniformLocation(prog, "uKeyDir"), preset.keyDir);
    gl.uniform3fv(gl.getUniformLocation(prog, "uKeyColor"), preset.keyColor);
    gl.uniform3fv(gl.getUniformLocation(prog, "uSky"), preset.sky);
    gl.uniform3fv(gl.getUniformLocation(prog, "uGround"), preset.ground);
    gl.uniform1i(gl.getUniformLocation(prog, "uGlass"), glass ? 1 : 0);

    for (const entry of buffers) {
      if (!entry.item.visible) continue;
      gl.bindVertexArray(entry.vao);
      gl.uniformMatrix4fv(gl.getUniformLocation(prog, "uModel"), false, entry.item.matrix);
      gl.uniform4fv(gl.getUniformLocation(prog, "uBaseColor"), entry.item.material.baseColorFactor);
      gl.uniform1f(gl.getUniformLocation(prog, "uMetallic"), entry.item.material.metallicFactor);
      gl.uniform1f(gl.getUniformLocation(prog, "uRoughness"), entry.item.material.roughnessFactor);
      gl.uniform1i(gl.getUniformLocation(prog, "uWireTint"), wireframe || entry.item.id === selectedItemId ? 1 : 0);
      gl.drawElements(wireframe ? gl.LINES : gl.TRIANGLES, entry.count, gl.UNSIGNED_INT, 0);
    }
    rafId = requestAnimationFrame(drawFrame);
  }

  function renderOutliner() {
    outlinerSectionEl.hidden = !active;
    if (!active) return;
    clear(outlinerTreeEl);
    if (loadError) {
      outlinerTreeEl.appendChild(el("div", "badge err", loadError));
    }
    for (const item of scene.items) {
      const row = el("div", `outliner-item ${item.id === selectedItemId ? "active" : ""}`);
      row.appendChild(el("span", "", `${item.name} (${item.triangles})`));
      row.appendChild(btn(item.visible ? "Vis" : "Off", "Toggle object visibility", (e) => {
        e.stopPropagation();
        item.visible = !item.visible;
        renderOutliner();
      }, item.visible ? "active" : ""));
      row.addEventListener("click", () => {
        selectedItemId = item.id;
        onSelectMesh(item);
        renderOutliner();
      });
      outlinerTreeEl.appendChild(row);
    }
  }

  function handleCanvasClick(ev) {
    if (!scene.items.length) return;
    const rect = glCanvasEl.getBoundingClientRect();
    const nx = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = 1 - ((ev.clientY - rect.top) / Math.max(1, rect.height)) * 2;
    const { eye, viewProj } = computeViewProj();
    const inv = mat4Invert(viewProj);
    const ray = inv ? unprojectRay(nx, ny, inv) : { origin: eye, dir: [0, 0, -1] };
    let bestDist = Infinity;
    let bestItem = null;
    for (const item of scene.items) {
      if (!item.visible) continue;
      const d = rayIntersectsAabb(ray.origin, ray.dir, item.aabb.min, item.aabb.max);
      if (d !== null && d < bestDist) { bestDist = d; bestItem = item; }
    }
    if (bestItem) {
      selectedItemId = bestItem.id;
      onSelectMesh(bestItem);
      renderOutliner();
    }
  }

  let dragging = false;
  let panDrag = false;
  let moved = false;
  let prev = { x: 0, y: 0 };
  const onContext = (e) => e.preventDefault();
  const onDown = (e) => {
    if (!active) return;
    dragging = true;
    panDrag = e.button === 2 || e.shiftKey;
    moved = false;
    prev = { x: e.clientX, y: e.clientY };
  };
  const onMove = (e) => {
    if (!dragging) return;
    const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
    prev = { x: e.clientX, y: e.clientY };
    if (panDrag) pan = { x: pan.x - dx * 0.01, y: pan.y + dy * 0.01 };
    else orbit = { theta: orbit.theta - dx * 0.01, phi: Math.max(-1.45, Math.min(1.45, orbit.phi + dy * 0.01)) };
    if (cameraSendTimer) clearTimeout(cameraSendTimer);
    cameraSendTimer = setTimeout(() => {
      sendWs(panDrag ? { type: "camera:pan", x: pan.x, y: pan.y } : { type: "camera:orbit", theta: orbit.theta, phi: orbit.phi, interactive: true });
    }, 60);
  };
  const onUp = (e) => {
    if (!dragging) return;
    dragging = false;
    if (cameraSendTimer) { clearTimeout(cameraSendTimer); cameraSendTimer = null; }
    if (moved) {
      sendWs(panDrag ? { type: "camera:pan", x: pan.x, y: pan.y } : { type: "camera:orbit", theta: orbit.theta, phi: orbit.phi, interactive: false });
    } else if (e.target === glCanvasEl) {
      handleCanvasClick(e);
    }
  };
  const onWheel = (e) => {
    if (!active) return;
    e.preventDefault();
    zoom = Math.max(0.8, Math.min(40, zoom * (e.deltaY > 0 ? 1.1 : 0.9)));
    sendWs({ type: "camera:zoom", zoom });
  };
  glCanvasEl.addEventListener("contextmenu", onContext);
  glCanvasEl.addEventListener("pointerdown", onDown);
  glCanvasEl.addEventListener("wheel", onWheel, { passive: false });
  if (typeof window !== "undefined") {
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  async function syncFrameState(nodeId, frame) {
    if (!active || !nodeId) return;
    if (stateFetchInFlight) { pendingSyncFrame = { nodeId, frame }; return; }
    stateFetchInFlight = true;
    try {
      const res = await fetch(`/api/studio/nodes/${encodeURIComponent(nodeId)}/scene-state?frame=${frame}`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.nodes)) {
          for (const animNode of data.nodes) {
            const target = scene.items.find((it) => it.name === animNode.name || it.id.startsWith(`${animNode.index}-`));
            if (target && Array.isArray(animNode.matrix) && animNode.matrix.length === 16) {
              target.matrix = new Float32Array(animNode.matrix);
            }
          }
        }
        if (Array.isArray(data.cameras) && data.cameras.length > 0) sceneCameras = data.cameras;
      }
    // Note: handled: frame-sync scene-state optional when non-3D node
    } catch {
      // ignore
    } finally {
      stateFetchInFlight = false;
      if (pendingSyncFrame && active) {
        const next = pendingSyncFrame;
        pendingSyncFrame = null;
        void syncFrameState(next.nodeId, next.frame);
      }
    }
  }

  async function activate(nodeId, frame = 0) {
    active = true;
    currentNodeId = nodeId;
    loadError = null;
    if (rafId) cancelAnimationFrame(rafId);
    if (parityMode === "gpu" && initGl()) {
      glCanvasEl.hidden = false;
      frameEl.hidden = true;
      emptyEl.style.display = "none";
      try {
        const res = await fetch(`/api/studio/nodes/${encodeURIComponent(nodeId)}/scene.glb`);
        if (!res.ok) {
          const errPayload = await res.json().catch(() => null);
          throw new Error(errPayload?.error || `HTTP ${res.status} loading scene.glb`);
        }
        scene = parseGlbBuffer(await res.arrayBuffer());
        sceneCameras = scene.cameras || [];
        uploadBuffers();
        await syncFrameState(nodeId, frame);
      } catch (err) {
        loadError = `3D fallback (CPU parity): ${err?.message || "GLB unavailable"}`;
        parityMode = "cpu";
        glCanvasEl.hidden = true;
        frameEl.hidden = false;
        sendWs?.({ type: "frame/request", frame, scale: 1, pass: "final", requestSeq: nextSeq ? nextSeq() : 1 });
      }
    } else if (parityMode === "gpu") {
      loadError = "3D fallback (CPU parity): WebGL2 context unavailable.";
      parityMode = "cpu";
      glCanvasEl.hidden = true;
      frameEl.hidden = false;
    }
    renderOutliner();
    if (parityMode === "gpu") drawFrame();
  }

  function deactivate() {
    active = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;
    glCanvasEl.hidden = true;
    outlinerSectionEl.hidden = true;
  }

  function applyCameraPreset(index) {
    const cam = sceneCameras[index] || scene.cameras[index] || {};
    selectedCameraId = cam.id || cam.name || `cam-${index + 1}`;
    if (Array.isArray(cam.position) && cam.position.length >= 3) {
      const [x, y, z] = cam.position;
      const r = Math.hypot(x, y, z) || 5.2;
      zoom = r;
      orbit = { theta: Math.atan2(x, z), phi: Math.asin(Math.max(-0.98, Math.min(0.98, y / r))) };
    } else {
      orbit = { theta: 0.5 * (index + 1), phi: index % 2 === 0 ? 0.35 : -0.15 };
    }
    pan = { x: 0, y: 0 };
    sendWs({ type: "camera:preset", presetId: selectedCameraId });
  }

  function renderToolbar(toolbarEl, state) {
    clear(toolbarEl);
    const left = el("div", "toolbar-group");
    left.appendChild(btn(parityMode === "gpu" ? "GPU WebGL2" : "CPU Parity 1:1", "Toggle GPU WebGL2 vs Server CPU Software Reference", () => {
      parityMode = parityMode === "gpu" ? "cpu" : "gpu";
      if (parityMode === "cpu") {
        glCanvasEl.hidden = true;
        sendWs({ type: "frame/request", frame: state.frame, scale: 1, pass: "final", requestSeq: nextSeq ? nextSeq() : 1 });
      } else if (currentNodeId) {
        void activate(currentNodeId, state.frame);
      }
      renderToolbar(toolbarEl, state);
    }, parityMode === "cpu" ? "active" : ""));

    if (sceneCameras.length > 0) {
      const camSel = el("select");
      camSel.title = "Select scene camera";
      for (let i = 0; i < sceneCameras.length; i += 1) {
        const cam = sceneCameras[i];
        const cid = cam.id || cam.name || `cam-${i + 1}`;
        const opt = el("option", "", `Cam: ${cam.name || cid}`);
        opt.value = String(i);
        if (cid === selectedCameraId) opt.selected = true;
        camSel.appendChild(opt);
      }
      camSel.addEventListener("change", () => applyCameraPreset(Number(camSel.value) || 0));
      left.appendChild(camSel);
    }

    const lightSel = el("select");
    for (const key of Object.keys(LIGHTING_PRESETS)) {
      const opt = el("option", "", `Env: ${key}`);
      opt.value = key;
      if (presetName === key) opt.selected = true;
      lightSel.appendChild(opt);
    }
    lightSel.addEventListener("change", () => { presetName = lightSel.value; });
    left.appendChild(lightSel);
    left.appendChild(btn("Wireframe", "Toggle wireframe edge tint", () => { wireframe = !wireframe; renderToolbar(toolbarEl, state); }, wireframe ? "active" : ""));
    left.appendChild(btn("Glass", "Toggle refractive glass transmission", () => { glass = !glass; renderToolbar(toolbarEl, state); }, glass ? "active" : ""));
    left.appendChild(btn("Reset Cam", "Reset orbit/pan (R)", () => {
      orbit = { theta: 0.65, phi: 0.35 };
      pan = { x: 0, y: 0 };
      zoom = 5.2;
      sendWs({ type: "camera:reset" });
    }));

    const right = el("div", "toolbar-group");
    right.appendChild(btn("Export .GLB", "Stream download binary GLB", () => {
      if (currentNodeId) triggerDownload(`${currentNodeId}.glb`, `/api/studio/export/stream?target=${encodeURIComponent(currentNodeId)}&format=glb`);
    }));
    right.appendChild(btn("Export .OBJ", "Download Wavefront OBJ", () => {
      const obj = exportMeshesToObj(scene.items);
      triggerDownload(`${currentNodeId || "scene"}.obj`, new Blob([obj], { type: "text/plain" }));
    }));
    right.appendChild(btn("4K Still", "Open PNG export modal", () => onRequestExport("png"), "btn-primary"));
    toolbarEl.append(left, right);
  }

  function dispose() {
    deactivate();
    clearBuffers();
    glCanvasEl.removeEventListener("contextmenu", onContext);
    glCanvasEl.removeEventListener("pointerdown", onDown);
    glCanvasEl.removeEventListener("wheel", onWheel);
    if (typeof window !== "undefined") {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    }
  }

  return { activate, deactivate, renderToolbar, applyCameraPreset, syncFrameState, dispose, isCpuParity: () => parityMode === "cpu" };
}
