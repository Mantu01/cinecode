import { btn, clear, el, triggerDownload } from "./dom.js";
import { createPlaybackClock } from "./timeline-clock.js";
import { activeSubtitleForClip, drawRuler, formatTimecode, subtitleLineFor } from "./timeline-draw.js";

// Bottom NLE transport, zoomable scrub, cue display & frame-only DOM updates
export function createTimelineNleController({ dockEl, subtitleEl, getState, sendWs, onSeek, onRequestFrame, onPlayhead, onCaptureStill }) {
  let zoomPx = 8;
  let snapFrame = true;
  let speed = 1;
  let inFrame = 0;
  let outFrame = null;
  let showSubtitles = false;
  let lastNodeId = null;
  let scrubSession = null;
  let playBtnEl = null;
  let timecodeEl = null;
  let rulerCanvas = null;
  let rulerWrap = null;
  let clipRefs = [];
  let totalFramesCache = 60;
  let fpsCache = 30;

  function bounds() {
    const state = getState();
    const total = Math.max(1, state.nodeMeta?.composition?.frames || 60);
    const minF = Math.min(Math.max(0, inFrame), Math.max(0, outFrame ?? total - 1));
    const maxF = outFrame !== null ? Math.min(total - 1, outFrame) : total - 1;
    return { minF, maxF };
  }

  const clock = createPlaybackClock({
    getState,
    getBounds: bounds,
    sendWs,
    requestFrame: typeof onRequestFrame === "function" ? onRequestFrame : null,
    onSpeed: () => speed,
    onPlayhead: (frame) => {
      if (typeof onPlayhead === "function") onPlayhead(frame);
      updateFrame(getState());
    },
  });

  function requestFinal(frame) {
    if (typeof onRequestFrame === "function") onRequestFrame(frame, { scale: 1, pass: "final", interactive: false });
    else onSeek(frame, false);
  }

  function redrawRuler() {
    drawRuler(rulerCanvas, rulerWrap, {
      zoomPx,
      span: totalFramesCache,
      currentFrame: getState().frame,
      inFrame,
      outFrame,
      scrubbing: Boolean(scrubSession),
    });
  }

  function stepFrame(delta) {
    const state = getState();
    const { minF, maxF } = bounds();
    const next = Math.max(minF, Math.min(maxF, state.frame + delta));
    clock.seekDraft(next);
    requestFinal(next);
    updateFrame(state);
  }

  function togglePlay() {
    const state = getState();
    const playing = !state.playing;
    state.playing = playing;
    sendWs({ type: playing ? "play" : "pause", frame: state.frame, fps: state.nodeMeta?.composition?.fps || 30, loop: state.loop });
    if (playing) {
      clock.start();
    } else {
      clock.stop();
      clock.settle();
    }
    updateFrame(getState());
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

  function renderSubtitleOverlay(state) {
    subtitleEl.hidden = !showSubtitles;
    if (!showSubtitles) return;
    subtitleEl.textContent = subtitleLineFor(state, true);
  }

  // Note: hot path for frame ticks; controls, sliders and clips are never recreated here
  function updateFrame(state) {
    if (playBtnEl) {
      playBtnEl.textContent = state.playing ? "Pause" : "Play";
      playBtnEl.className = state.playing ? "active" : "";
    }
    if (timecodeEl) timecodeEl.textContent = `${formatTimecode(state.frame, fpsCache)} | F ${state.frame}/${Math.max(0, totalFramesCache - 1)}`;
    redrawRuler();
    const nowSec = state.frame / Math.max(1, fpsCache);
    for (const ref of clipRefs) {
      ref.el.classList.toggle("now", nowSec >= ref.start && nowSec <= ref.start + ref.dur);
    }
    clock.updateGain(state);
    renderSubtitleOverlay(state);
  }

  function render(state) {
    const nodeId = state.selected?.id ?? null;
    if (nodeId !== lastNodeId) {
      lastNodeId = nodeId;
      const wa = state.nodeMeta?.composition?.workArea;
      inFrame = typeof wa?.inFrame === "number" ? wa.inFrame : 0;
      outFrame = typeof wa?.outFrame === "number" ? wa.outFrame : null;
      clock.stop();
    }
    playBtnEl = null;
    timecodeEl = null;
    rulerCanvas = null;
    rulerWrap = null;
    clipRefs = [];
    dockEl.hidden = state.nodeMeta?.isSingleStill === true;
    clear(dockEl);
    if (dockEl.hidden) return;

    const meta = state.nodeMeta;
    const totalFrames = Math.max(1, meta?.composition?.frames || 60);
    const fps = meta?.composition?.fps || 30;
    totalFramesCache = totalFrames;
    fpsCache = fps;

    const bar = el("div", "nle-controls");
    const left = el("div", "chrome-group");
    playBtnEl = btn(state.playing ? "Pause" : "Play", "Play/Pause (Space)", togglePlay, state.playing ? "active" : "");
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
    });

    left.append(playBtnEl, prevBtn, nextBtn, loopBtn, inBtn, outBtn, speedSel);
    timecodeEl = el("span", "", `${formatTimecode(state.frame, fps)} | F ${state.frame}/${totalFrames - 1}`);
    left.appendChild(timecodeEl);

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

    rulerWrap = el("div", "nle-ruler-scroll");
    rulerCanvas = el("canvas", "nle-ruler");
    rulerWrap.appendChild(rulerCanvas);
    const rulerRow = el("div", "nle-track nle-ruler-row");
    const rulerHead = el("div", "nle-track-head");
    rulerHead.appendChild(el("span", "", "Timeline"));
    rulerRow.append(rulerHead, rulerWrap);
    zoomInput.addEventListener("input", () => {
      zoomPx = Number(zoomInput.value);
      applyTimelineZoom();
      redrawRuler();
    });
    const scrubAtEvent = (ev, finalPass) => {
      const rect = rulerCanvas.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
      const raw = ratio * Math.max(1, totalFrames - 1);
      const target = snapFrame ? Math.round(raw) : Math.floor(raw);
      clock.seekDraft(target);
      updateFrame(getState());
      if (finalPass) {
        onRequestFrame(target, { scale: 1, pass: "final", interactive: false });
      }
    };
    rulerCanvas.addEventListener("pointerdown", (ev) => {
      scrubSession = { scrub: scrubAtEvent };
      scrubAtEvent(ev, false);
    });

    const tracksWrap = el("div", "nle-tracks");
    const tracks = meta?.tracks || [];
    const duration = Math.max(0.01, meta?.composition?.duration || (totalFrames / fps));
    const hiddenSet = new Set(state.layers.hiddenTrackIds || []);
    const soloSet = new Set(state.layers.soloTrackIds || []);
    const mutedSet = new Set(state.layers.mutedTrackIds || []);
    const nowSec = state.frame / fps;
    const laneEls = [];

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
        const start = Number(clip.start) || 0;
        const dur = Number.isFinite(Number(clip.duration)) ? Number(clip.duration) : Math.max(0.1, (Number(clip.end) || duration) - start);
        const label = clip.type === "subtitle" || track.kind === "subtitle" ? activeSubtitleForClip(clip, nowSec) : (clip.name || clip.type);
        const clipEl = el("div", `nle-clip ${nowSec >= start && nowSec <= start + dur ? "now" : ""}`, label);
        clipEl.style.left = `${(start / duration) * 100}%`;
        clipEl.style.width = `${Math.max(2, (dur / duration) * 100)}%`;
        lane.appendChild(clipEl);
        clipRefs.push({ el: clipEl, start, dur });
      }
      laneEls.push(lane);
      row.append(head, lane);
      tracksWrap.appendChild(row);
    }
    const applyTimelineZoom = () => {
      const pxWidth = Math.max(rulerWrap.clientWidth || 600, Math.round(totalFrames * zoomPx));
      for (const lane of laneEls) lane.style.minWidth = `${pxWidth}px`;
    };
    const scrollHost = el("div", "nle-timeline-scroll");
    scrollHost.append(rulerRow, tracksWrap);
    dockEl.appendChild(scrollHost);
    applyTimelineZoom();
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(redrawRuler);
  }

  function dispose() {
    clock.dispose();
    if (typeof window !== "undefined") {
      window.removeEventListener("pointermove", onWindowPointerMove);
      window.removeEventListener("pointerup", onWindowPointerUp);
    }
  }

  return {
    render,
    updateFrame,
    notifyFrame: (seq, error) => clock.notify(seq, error),
    togglePlay,
    stepFrame,
    stopLoop: () => clock.stop(),
    dispose,
    setIn: (f) => { inFrame = f; },
    setOut: (f) => { outFrame = f; },
  };
}
