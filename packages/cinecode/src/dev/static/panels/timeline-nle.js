import { btn, clear, el, triggerDownload } from "./dom.js";

function formatTimecode(frame, fps) {
  const safeFps = Math.max(1, fps || 30);
  const totalSec = Math.floor(frame / safeFps);
  const ff = Math.floor(frame % safeFps);
  const ss = totalSec % 60;
  const mm = Math.floor(totalSec / 60) % 60;
  const hh = Math.floor(totalSec / 3600);
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)}`;
}

function activeSubtitleForClip(clip, sec) {
  if (Array.isArray(clip.cues) && clip.cues.length > 0) {
    const matches = clip.cues.filter((q) => sec >= q.startTime && sec <= q.endTime);
    if (matches.length > 0) return matches.map((m) => m.text).join(" / ");
    return clip.cues[0].text;
  }
  return clip.text || clip.name || "Subtitle";
}

function isAudioAudible(state) {
  const tracks = (state.nodeMeta?.tracks || []).filter((t) => t.kind === "audio");
  if (tracks.length === 0) return true;
  const soloSet = new Set(state.layers?.soloTrackIds || []);
  const mutedSet = new Set(state.layers?.mutedTrackIds || []);
  const hiddenSet = new Set(state.layers?.hiddenTrackIds || []);
  return tracks.some((t) => {
    const id = t.id || t.name;
    if (mutedSet.has(id) || hiddenSet.has(id) || t.muted) return false;
    return soloSet.size === 0 || soloSet.has(id);
  });
}

// Bottom NLE transport, zoomable scrub, cue display & O(1)-listener WebAudio sync
export function createTimelineNleController({ dockEl, subtitleEl, getState, sendWs, onSeek, onCaptureStill }) {
  let zoomPx = 8;
  let snapFrame = true;
  let speed = 1;
  let inFrame = 0;
  let outFrame = null;
  let showSubtitles = false;
  let rafId = null;
  let lastTick = 0;
  let audioCtx = null;
  let audioGain = null;
  let audioSource = null;
  let cachedAudioKey = null;
  let decodedAudioBuf = null;
  let lastNodeId = null;
  let scrubSession = null;

  function updateAudioGain(state) {
    if (audioGain) audioGain.gain.value = isAudioAudible(state) ? 1 : 0;
  }

  function stopAudioSync() {
    if (audioSource) {
      try {
        audioSource.stop();
      // Note: handled: source may already be stopped
      } catch {
        // ignore
      }
      audioSource = null;
    }
  }

  async function ensureAudioBuffer(state) {
    if (!state.selected) return null;
    const key = `${state.selected.id}:${state.graphRevision ?? 0}`;
    if (cachedAudioKey === key && decodedAudioBuf) return decodedAudioBuf;
    const Ctx = typeof window !== "undefined" ? (window.AudioContext || window.webkitAudioContext) : null;
    if (!Ctx) return null;
    if (!audioCtx) audioCtx = new Ctx();
    const res = await fetch(`/api/studio/nodes/${encodeURIComponent(state.selected.id)}/audio.wav`);
    if (!res.ok) return null;
    decodedAudioBuf = await audioCtx.decodeAudioData(await res.arrayBuffer());
    cachedAudioKey = key;
    return decodedAudioBuf;
  }

  async function startAudioSync(state) {
    stopAudioSync();
    if (!state.selected) return;
    try {
      const buf = await ensureAudioBuffer(state);
      if (!buf || !audioCtx) return;
      if (audioCtx.state === "suspended") await audioCtx.resume();
      if (!audioGain) {
        audioGain = audioCtx.createGain();
        audioGain.connect(audioCtx.destination);
      }
      updateAudioGain(state);
      const src = audioCtx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = speed;
      src.connect(audioGain);
      const fps = state.nodeMeta?.composition?.fps || 30;
      const offset = Math.max(0, Math.min(buf.duration, state.frame / fps));
      src.start(0, offset);
      audioSource = src;
    // Note: handled: audio preview optional when browser blocks autoplay
    } catch {
      stopAudioSync();
    }
  }

  function stopLoop() {
    if (rafId !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId);
    rafId = null;
    stopAudioSync();
  }

  function stepFrame(delta) {
    const state = getState();
    const total = Math.max(1, state.nodeMeta?.composition?.frames || 60);
    const next = Math.max(0, Math.min(total - 1, state.frame + delta));
    onSeek(next, false);
  }

  function togglePlay() {
    const state = getState();
    const playing = !state.playing;
    sendWs({ type: playing ? "play" : "pause", frame: state.frame, fps: state.nodeMeta?.composition?.fps || 30, loop: state.loop });
    if (!playing) {
      stopLoop();
      return;
    }
    void startAudioSync(state);
    lastTick = performance.now();
    const tick = (now) => {
      const cur = getState();
      if (!cur.playing) {
        stopLoop();
        return;
      }
      const fps = cur.nodeMeta?.composition?.fps || 30;
      const total = Math.max(1, cur.nodeMeta?.composition?.frames || 60);
      const minF = Math.max(0, inFrame);
      const maxF = outFrame !== null ? Math.min(total - 1, outFrame) : total - 1;
      const intervalMs = 1000 / (fps * speed);
      if (now - lastTick >= intervalMs) {
        lastTick = now;
        let next = cur.frame + 1;
        if (next > maxF) {
          if (!cur.loop) {
            sendWs({ type: "pause", frame: maxF });
            stopLoop();
            return;
          }
          next = minF;
        }
        onSeek(next, true);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  }

  const onWindowPointerMove = (ev) => {
    if (!scrubSession) return;
    scrubSession.scrub(ev, false);
  };
  const onWindowPointerUp = (ev) => {
    if (!scrubSession) return;
    const s = scrubSession;
    scrubSession = null;
    s.scrub(ev, true);
  };
  if (typeof window !== "undefined") {
    window.addEventListener("pointermove", onWindowPointerMove);
    window.addEventListener("pointerup", onWindowPointerUp);
  }

  function drawRuler(canvas, scrollWrap, totalFrames, currentFrame) {
    const viewW = Math.max(320, scrollWrap?.clientWidth || canvas.clientWidth || 640);
    const span = Math.max(1, totalFrames);
    const width = Math.max(viewW, Math.round(span * zoomPx));
    canvas.width = width;
    canvas.height = 28;
    canvas.style.width = `${width}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#0c0e13";
    ctx.fillRect(0, 0, width, 28);
    const pxPerStep = Math.max(40, Math.round(zoomPx * 5));
    const step = Math.max(1, Math.round(pxPerStep / Math.max(1, zoomPx)));
    ctx.strokeStyle = "#3a404d";
    ctx.fillStyle = "#9ca3af";
    ctx.font = "10px monospace";
    for (let f = 0; f <= span; f += step) {
      const x = Math.round((f / span) * width);
      ctx.beginPath();
      ctx.moveTo(x, 16);
      ctx.lineTo(x, 28);
      ctx.stroke();
      ctx.fillText(String(f), x + 2, 12);
    }
    if (outFrame !== null && outFrame > inFrame) {
      const x1 = (inFrame / span) * width;
      const x2 = (outFrame / span) * width;
      ctx.fillStyle = "rgba(56, 189, 248, 0.18)";
      ctx.fillRect(x1, 0, Math.max(2, x2 - x1), 28);
    }
    const px = Math.round((Math.min(span, currentFrame) / span) * width);
    ctx.strokeStyle = "#f5b544";
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, 28);
    ctx.stroke();
    if (scrollWrap && width > viewW && !scrubSession) {
      const targetScroll = Math.max(0, px - Math.floor(viewW / 2));
      if (Math.abs(scrollWrap.scrollLeft - targetScroll) > viewW * 0.35) scrollWrap.scrollLeft = targetScroll;
    }
  }

  function renderSubtitleOverlay(state) {
    subtitleEl.hidden = !showSubtitles;
    if (!showSubtitles) return;
    const tracks = state.nodeMeta?.tracks || [];
    const fps = state.nodeMeta?.composition?.fps || 30;
    const sec = state.frame / fps;
    const active = [];
    for (const t of tracks) {
      for (const c of t.clips || []) {
        const end = c.end ?? ((c.start || 0) + (c.duration || 0));
        if ((t.kind === "subtitle" || c.type === "subtitle") && sec >= (c.start || 0) && sec <= end) {
          active.push(activeSubtitleForClip(c, sec));
        }
      }
    }
    subtitleEl.textContent = active.length > 0 ? active.join(" | ") : `TC ${formatTimecode(state.frame, fps)}`;
  }

  function render(state) {
    const nodeId = state.selected?.id ?? null;
    if (nodeId !== lastNodeId) {
      lastNodeId = nodeId;
      inFrame = 0;
      outFrame = null;
      cachedAudioKey = null;
      decodedAudioBuf = null;
      stopLoop();
    }
    updateAudioGain(state);
    renderSubtitleOverlay(state);
    dockEl.hidden = state.nodeMeta?.isSingleStill === true;
    clear(dockEl);
    if (dockEl.hidden) return;

    const meta = state.nodeMeta;
    const totalFrames = Math.max(1, meta?.composition?.frames || 60);
    const fps = meta?.composition?.fps || 30;

    const bar = el("div", "nle-controls");
    const left = el("div", "chrome-group");
    const playBtn = btn(state.playing ? "Pause" : "Play", "Play/Pause (Space)", togglePlay, state.playing ? "active" : "");
    const prevBtn = btn("-1", "Step back 1 frame (Left)", () => stepFrame(-1));
    const nextBtn = btn("+1", "Step forward 1 frame (Right)", () => stepFrame(1));
    const loopBtn = btn(state.loop ? "Loop:On" : "Loop:Off", "Toggle loop", () => sendWs({ type: "loop", loop: !state.loop }), state.loop ? "active" : "");
    const inBtn = btn(`In:${inFrame}`, "Set In point (I)", () => { inFrame = state.frame; render(getState()); });
    const outBtn = btn(`Out:${outFrame ?? totalFrames - 1}`, "Set Out point (O)", () => { outFrame = state.frame; render(getState()); });

    const speedSel = el("select");
    speedSel.title = "Playback speed";
    for (const s of [0.25, 0.5, 1, 2]) {
      const opt = el("option", "", `${s}x`);
      opt.value = String(s);
      if (speed === s) opt.selected = true;
      speedSel.appendChild(opt);
    }
    speedSel.addEventListener("change", () => {
      speed = Number(speedSel.value) || 1;
      if (audioSource) audioSource.playbackRate.value = speed;
    });

    left.append(playBtn, prevBtn, nextBtn, loopBtn, inBtn, outBtn, speedSel);
    left.appendChild(el("span", "", `${formatTimecode(state.frame, fps)} | F ${state.frame}/${totalFrames - 1}`));

    const right = el("div", "chrome-group");
    const zoomInput = el("input");
    zoomInput.type = "range";
    zoomInput.min = "2";
    zoomInput.max = "30";
    zoomInput.value = String(zoomPx);
    zoomInput.title = "Timeline ruler zoom";
    const snapBtn = btn(snapFrame ? "Snap:On" : "Snap:Off", "Snap scrub to integer frame", () => { snapFrame = !snapFrame; render(getState()); }, snapFrame ? "active" : "");
    const subBtn = btn("Subs", "Toggle subtitle overlay", () => { showSubtitles = !showSubtitles; render(getState()); }, showSubtitles ? "active" : "");
    const saveStillBtn = btn("Save PNG", "Stream download current frame PNG", () => {
      if (state.selected) {
        triggerDownload(`${state.selected.id}-f${state.frame}.png`, `/api/studio/export/stream?target=${encodeURIComponent(state.selected.id)}&format=png&frame=${state.frame}`);
      } else {
        onCaptureStill("save");
      }
    });
    const copyStillBtn = btn("Copy PNG", "Copy current viewport PNG to clipboard", () => onCaptureStill("copy"));
    right.append(el("span", "kv-key", "Zoom"), zoomInput, snapBtn, subBtn, saveStillBtn, copyStillBtn);

    bar.append(left, right);
    dockEl.appendChild(bar);

    const rulerScroll = el("div", "nle-ruler-scroll");
    const ruler = el("canvas", "nle-ruler");
    rulerScroll.appendChild(ruler);
    zoomInput.addEventListener("input", () => {
      zoomPx = Number(zoomInput.value);
      drawRuler(ruler, rulerScroll, totalFrames, state.frame);
    });
    const scrubAtEvent = (ev, finalPass) => {
      const rect = ruler.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
      const raw = ratio * Math.max(1, totalFrames - 1);
      const target = snapFrame ? Math.round(raw) : Math.floor(raw);
      onSeek(target, !finalPass);
    };
    ruler.addEventListener("pointerdown", (ev) => {
      scrubSession = { scrub: scrubAtEvent };
      scrubAtEvent(ev, false);
    });
    dockEl.appendChild(rulerScroll);

    const tracksWrap = el("div", "nle-tracks");
    const tracks = meta?.tracks || [];
    const duration = Math.max(0.01, meta?.composition?.duration || (totalFrames / fps));
    const hiddenSet = new Set(state.layers.hiddenTrackIds || []);
    const soloSet = new Set(state.layers.soloTrackIds || []);
    const mutedSet = new Set(state.layers.mutedTrackIds || []);
    const nowSec = state.frame / fps;

    for (const track of tracks) {
      const row = el("div", "nle-track");
      const head = el("div", "nle-track-head");
      const tid = track.id || track.name;
      const isVis = !hiddenSet.has(tid);
      const visB = btn(isVis ? "V" : "-", "Toggle track visibility", () => sendWs({ type: "layer:visibility", targetKind: "track", targetId: tid, visible: !isVis }), isVis ? "active" : "");
      const isSolo = soloSet.has(tid);
      const soloB = btn("S", "Solo track", () => sendWs({ type: "layer:solo", targetId: tid, solo: !isSolo }), isSolo ? "active" : "");
      const isMute = mutedSet.has(tid);
      const muteB = btn("M", "Mute track", () => sendWs({ type: "layer:mute", targetId: tid, muted: !isMute }), isMute ? "active" : "");
      head.append(visB, soloB, muteB, el("span", "", track.name || tid));

      const lane = el("div", "nle-lane");
      for (const clip of track.clips || []) {
        const start = clip.start || 0;
        const dur = clip.duration ?? Math.max(0.1, (clip.end ?? duration) - start);
        const label = clip.type === "subtitle" || track.kind === "subtitle" ? activeSubtitleForClip(clip, nowSec) : (clip.name || clip.type);
        const clipEl = el("div", `nle-clip ${nowSec >= start && nowSec <= start + dur ? "now" : ""}`, label);
        clipEl.style.left = `${(start / duration) * 100}%`;
        clipEl.style.width = `${Math.max(2, (dur / duration) * 100)}%`;
        lane.appendChild(clipEl);
      }
      row.append(head, lane);
      tracksWrap.appendChild(row);
    }
    dockEl.appendChild(tracksWrap);
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => drawRuler(ruler, rulerScroll, totalFrames, state.frame));
  }

  function dispose() {
    stopLoop();
    if (typeof window !== "undefined") {
      window.removeEventListener("pointermove", onWindowPointerMove);
      window.removeEventListener("pointerup", onWindowPointerUp);
    }
  }

  return { render, togglePlay, stepFrame, stopLoop, dispose, setIn: (f) => { inFrame = f; }, setOut: (f) => { outFrame = f; } };
}
