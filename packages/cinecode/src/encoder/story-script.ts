/** Inline browser player runtime script for self-contained HTML5 story bundles. */
export function buildStoryPlayerScript(): string {
  return String.raw`(function () {
  var raw = document.getElementById("cinecode-story-data");
  var story = JSON.parse(raw ? raw.textContent : "{}");
  var canvas = document.getElementById("viewCanvas");
  var glCanvas = document.getElementById("glCanvas");
  var view3dBtn = document.getElementById("view3dBtn");
  var scrubber = document.getElementById("scrubber");
  var playBtn = document.getElementById("playBtn");
  var timecode = document.getElementById("timecode");
  var trackList = document.getElementById("trackList");
  var commentList = document.getElementById("commentList");
  var audioEl = document.getElementById("storyAudio");
  var ctx = canvas.getContext("2d");

  var fps = Math.max(1, Number(story.fps) || 30);
  var totalFrames = Math.max(1, Number(story.totalFrames) || 1);
  var currentFrame = 0;
  var isPlaying = false;
  var mode3d = false;
  var comments = [];
  var hiddenTracks = Object.create(null);

  var framesByIndex = Object.create(null);
  var sortedFrameIdx = [];
  var imageCache = Object.create(null);
  (story.frames || []).forEach(function (f) {
    framesByIndex[f.index] = f.pngDataUrl;
    sortedFrameIdx.push(f.index);
  });
  sortedFrameIdx.sort(function (a, b) { return a - b; });

  (story.tracks || []).forEach(function (track, idx) {
    var row = document.createElement("label");
    row.className = "track-item";
    var nameSpan = document.createElement("span");
    nameSpan.textContent = (track.name || ("Track " + (idx + 1))) + " (" + track.kind + ", " + track.clips.length + ")";
    var toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.checked = true;
    toggle.addEventListener("change", function () {
      if (toggle.checked) delete hiddenTracks[idx];
      else hiddenTracks[idx] = true;
      renderFrame(currentFrame);
    });
    row.appendChild(nameSpan);
    row.appendChild(toggle);
    trackList.appendChild(row);
  });

  function nearestKeyFrameUrl(frame) {
    if (framesByIndex[frame]) return framesByIndex[frame];
    if (sortedFrameIdx.length === 0) return null;
    var best = sortedFrameIdx[0];
    for (var i = 1; i < sortedFrameIdx.length; i += 1) {
      if (sortedFrameIdx[i] <= frame) best = sortedFrameIdx[i];
      else break;
    }
    return framesByIndex[best] || null;
  }

  function drawClipFallback(frame) {
    var sec = frame / fps;
    ctx.fillStyle = story.background || "#0f172a";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    (story.tracks || []).forEach(function (track, tIdx) {
      if (hiddenTracks[tIdx] || track.kind === "audio") return;
      (track.clips || []).forEach(function (clip) {
        if (sec < clip.startSec || sec > clip.endSec) return;
        ctx.save();
        ctx.globalAlpha = typeof clip.opacity === "number" ? clip.opacity : 1;
        var x = typeof clip.x === "number" ? clip.x : canvas.width * 0.5;
        var y = typeof clip.y === "number" ? clip.y : canvas.height * 0.5;
        var w = typeof clip.width === "number" ? clip.width : Math.round(canvas.width * 0.28);
        var h = typeof clip.height === "number" ? clip.height : Math.round(canvas.height * 0.16);
        if (clip.type === "solid") {
          ctx.fillStyle = clip.color || "#1e293b";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        } else if (clip.type === "shape") {
          ctx.fillStyle = clip.color || "#38bdf8";
          ctx.fillRect(x - w / 2, y - h / 2, w, h);
        } else if (clip.type === "text") {
          ctx.fillStyle = clip.color || "#f8fafc";
          ctx.font = "600 36px system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(clip.label || "Text", x, y);
        } else {
          ctx.strokeStyle = "#64748b";
          ctx.lineWidth = 2;
          ctx.strokeRect(x - w / 2, y - h / 2, w, h);
        }
        ctx.restore();
      });
    });
  }

  function drawAnnotations(frame) {
    comments.forEach(function (c, i) {
      if (Math.abs(c.frame - frame) > 2) return;
      ctx.save();
      ctx.fillStyle = "#f59e0b";
      ctx.beginPath();
      ctx.arc(c.x, c.y, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#0f172a";
      ctx.font = "700 12px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(i + 1), c.x, c.y);
      ctx.restore();
    });
    if (story.watermarkText) {
      ctx.save();
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = "#e2e8f0";
      ctx.font = "600 14px system-ui, sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(story.watermarkText, canvas.width - 16, canvas.height - 16);
      ctx.restore();
    }
  }

  function renderFrame(frame) {
    currentFrame = Math.max(0, Math.min(totalFrames - 1, frame));
    var url = nearestKeyFrameUrl(currentFrame);
    if (url) {
      var cached = imageCache[url];
      if (!cached) {
        cached = new Image();
        cached.onload = function () { renderFrame(currentFrame); };
        cached.src = url;
        imageCache[url] = cached;
      }
      if (cached.complete && cached.naturalWidth > 0) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(cached, 0, 0, canvas.width, canvas.height);
      } else {
        drawClipFallback(currentFrame);
      }
    } else {
      drawClipFallback(currentFrame);
    }
    drawAnnotations(currentFrame);
    var sec = (currentFrame / fps).toFixed(2);
    timecode.textContent = sec + "s (" + (currentFrame + 1) + " / " + totalFrames + ")";
    scrubber.value = String(currentFrame);
  }

  scrubber.addEventListener("input", function (e) {
    var val = parseInt(e.target.value, 10) || 0;
    if (audioEl && audioEl.duration) {
      audioEl.currentTime = val / fps;
    }
    renderFrame(val);
  });

  playBtn.addEventListener("click", function () {
    isPlaying = !isPlaying;
    playBtn.textContent = isPlaying ? "Pause" : "Play";
    if (audioEl) {
      if (isPlaying) {
        audioEl.currentTime = currentFrame / fps;
        audioEl.play().catch(function () {});
      } else {
        audioEl.pause();
      }
    }
    if (isPlaying) tick();
  });

  function tick() {
    if (!isPlaying) return;
    currentFrame = (currentFrame + 1) % totalFrames;
    renderFrame(currentFrame);
    setTimeout(function () { requestAnimationFrame(tick); }, 1000 / fps);
  }

  canvas.addEventListener("click", function (e) {
    var rect = canvas.getBoundingClientRect();
    var x = Math.round((e.clientX - rect.left) * (canvas.width / rect.width));
    var y = Math.round((e.clientY - rect.top) * (canvas.height / rect.height));
    var note = prompt("Review comment at " + (currentFrame / fps).toFixed(2) + "s:");
    if (!note) return;
    var entry = { frame: currentFrame, x: x, y: y, text: note };
    comments.push(entry);
    var item = document.createElement("button");
    item.type = "button";
    item.className = "comment-item";
    item.textContent = "[" + (entry.frame / fps).toFixed(2) + "s] #" + comments.length + ": " + entry.text;
    item.addEventListener("click", function () { renderFrame(entry.frame); });
    commentList.appendChild(item);
    renderFrame(currentFrame);
  });

  if (story.scene3dGlbBase64 && view3dBtn && glCanvas) {
    view3dBtn.hidden = false;
    var yaw = 0.6;
    var pitch = 0.35;
    var dist = 3.2;
    var drag = null;
    var glReady = false;
    view3dBtn.addEventListener("click", function () {
      mode3d = !mode3d;
      canvas.hidden = mode3d;
      glCanvas.hidden = !mode3d;
      view3dBtn.textContent = mode3d ? "2D Frames" : "3D Orbit";
      if (mode3d && !glReady) { glReady = true; initGlbViewer(); }
    });
    glCanvas.addEventListener("pointerdown", function (e) { drag = { x: e.clientX, y: e.clientY }; });
    window.addEventListener("pointerup", function () { drag = null; });
    glCanvas.addEventListener("pointermove", function (e) {
      if (!drag) return;
      yaw += (e.clientX - drag.x) * 0.01;
      pitch = Math.max(-1.4, Math.min(1.4, pitch + (e.clientY - drag.y) * 0.01));
      drag = { x: e.clientX, y: e.clientY };
    });
    glCanvas.addEventListener("wheel", function (e) {
      e.preventDefault();
      dist = Math.max(1.2, Math.min(10, dist + e.deltaY * 0.002));
    });
    function initGlbViewer() {
      var gl = glCanvas.getContext("webgl");
      if (!gl) return;
      var binStr = atob(story.scene3dGlbBase64);
      var bytes = new Uint8Array(binStr.length);
      for (var i = 0; i < binStr.length; i += 1) bytes[i] = binStr.charCodeAt(i);
      var dv = new DataView(bytes.buffer);
      if (dv.getUint32(0, true) !== 0x46546c67) return;
      var jsonLen = dv.getUint32(12, true);
      var gltf = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLen)));
      var binStart = 20 + jsonLen + 8;
      var bin = bytes.subarray(binStart);
      var prim = gltf.meshes && gltf.meshes[0] && gltf.meshes[0].primitives && gltf.meshes[0].primitives[0];
      if (!prim || prim.attributes.POSITION === undefined) return;
      var accPos = gltf.accessors[prim.attributes.POSITION];
      var bvPos = gltf.bufferViews[accPos.bufferView];
      var posArr = new Float32Array(bin.buffer, bin.byteOffset + (bvPos.byteOffset || 0) + (accPos.byteOffset || 0), accPos.count * 3);
      var vsSrc = "attribute vec3 p; uniform mat4 m; varying vec3 v; void main(){ v=p; gl_Position=m*vec4(p,1.0); }";
      var fsSrc = "precision mediump float; varying vec3 v; void main(){ vec3 c=normalize(abs(v)+0.25); gl_FragColor=vec4(c,1.0); }";
      function sh(t, s) { var o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; }
      var pr = gl.createProgram();
      gl.attachShader(pr, sh(gl.VERTEX_SHADER, vsSrc));
      gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fsSrc));
      gl.linkProgram(pr);
      gl.useProgram(pr);
      var buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, posArr, gl.STATIC_DRAW);
      var loc = gl.getAttribLocation(pr, "p");
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
      var idxBuf = null;
      var count = accPos.count;
      var idxType = gl.UNSIGNED_SHORT;
      if (prim.indices !== undefined) {
        var accIdx = gltf.accessors[prim.indices];
        var bvIdx = gltf.bufferViews[accIdx.bufferView];
        var rawIdx = bytes.subarray(binStart + (bvIdx.byteOffset || 0) + (accIdx.byteOffset || 0), binStart + (bvIdx.byteOffset || 0) + (accIdx.byteOffset || 0) + accIdx.count * (accIdx.componentType === 5125 ? 4 : 2));
        idxBuf = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(Array.from(accIdx.componentType === 5125 ? new Uint32Array(rawIdx.buffer, rawIdx.byteOffset, accIdx.count) : new Uint16Array(rawIdx.buffer, rawIdx.byteOffset, accIdx.count))), gl.STATIC_DRAW);
        count = accIdx.count;
      }
      var uMat = gl.getUniformLocation(pr, "m");
      gl.enable(gl.DEPTH_TEST);
      function draw3d() {
        gl.viewport(0, 0, glCanvas.width, glCanvas.height);
        gl.clearColor(0.05, 0.08, 0.14, 1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        var cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
        var s = 1 / dist;
        var mat = new Float32Array([
          cy * s, sy * sp * s, sy * cp * s, 0,
          0, cp * s, -sp * s, 0,
          -sy * s, cy * sp * s, cy * cp * s, 0,
          0, 0, 0, 1
        ]);
        gl.uniformMatrix4fv(uMat, false, mat);
        if (idxBuf) gl.drawElements(gl.TRIANGLES, count, idxType, 0);
        else gl.drawArrays(gl.TRIANGLES, 0, count);
        if (mode3d) requestAnimationFrame(draw3d);
      }
      draw3d();
    }
  }

  renderFrame(0);
})();`;
}
