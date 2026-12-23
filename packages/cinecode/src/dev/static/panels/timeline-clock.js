// Single-flight playback clock: AudioContext-locked playhead, coalesced draft frames and one settle refine

export function isAudioAudible(state) {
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

export function createPlaybackClock({ getState, getBounds, sendWs, requestFrame, onPlayhead, onSpeed }) {
  const DRAFT_SCALE = 0.5;
  const SETTLE_MS = 80;
  let audioCtx = null;
  let audioGain = null;
  let audioSource = null;
  let cachedAudioKey = null;
  let decodedAudioBuf = null;
  let rafId = null;
  let inFlight = null;
  let pendingTarget = null;
  let settleTimer = null;
  let clock = null;
  let displayFrame = 0;

  function speed() {
    return typeof onSpeed === "function" ? onSpeed() : 1;
  }

  function updateGain(state) {
    if (audioGain) audioGain.gain.value = isAudioAudible(state) ? 1 : 0;
  }

  function stopAudio() {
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

  async function ensureBuffer(state) {
    if (!state.selected) return null;
    const key = `${state.selected.id}:${state.nodeMeta?.audioRevision ?? 0}`;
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

  async function startAudio(state, frame) {
    stopAudio();
    if (!state.selected) return;
    try {
      const buf = await ensureBuffer(state);
      if (!buf || !audioCtx) return;
      if (audioCtx.state === "suspended") await audioCtx.resume();
      if (!audioGain) {
        audioGain = audioCtx.createGain();
        audioGain.connect(audioCtx.destination);
      }
      updateGain(state);
      const src = audioCtx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = speed();
      src.connect(audioGain);
      const fps = state.nodeMeta?.composition?.fps || 30;
      src.start(0, Math.max(0, Math.min(buf.duration, frame / fps)));
      audioSource = src;
      if (clock) clock = { ...clock, startSec: audioCtx.currentTime, startFrame: frame, useAudio: true };
    // Note: handled: audio preview optional when browser blocks autoplay
    } catch {
      stopAudio();
    }
  }

  function request(frame, options) {
    return typeof requestFrame === "function" ? requestFrame(frame, options) : null;
  }

  function requestDraft(frame) {
    if (inFlight !== null) {
      pendingTarget = frame;
      return;
    }
    inFlight = request(frame, { scale: DRAFT_SCALE, pass: "draft", interactive: true });
    if (inFlight === null || inFlight === undefined) inFlight = -1;
  }

  function notify(seq, error) {
    if (error) {
      inFlight = null;
      if (pendingTarget !== null) {
        const next = pendingTarget;
        pendingTarget = null;
        requestDraft(next);
      }
      return;
    }
    if (inFlight !== null && inFlight >= 0 && (typeof seq !== "number" || seq < inFlight)) return;
    inFlight = null;
    if (pendingTarget !== null) {
      const next = pendingTarget;
      pendingTarget = null;
      requestDraft(next);
    }
  }

  function settle() {
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      settleTimer = null;
      const cur = getState();
      request(cur.frame, { scale: 1, pass: "final", interactive: false });
    }, SETTLE_MS);
  }

  function stop() {
    if (rafId !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId);
    rafId = null;
    clock = null;
    inFlight = null;
    pendingTarget = null;
    if (settleTimer) {
      clearTimeout(settleTimer);
      settleTimer = null;
    }
    stopAudio();
  }

  function start() {
    const state = getState();
    inFlight = null;
    pendingTarget = null;
    displayFrame = state.frame;
    const nowSec = performance.now() / 1000;
    clock = { startSec: nowSec, startFrame: state.frame, useAudio: false };
    void startAudio(state, state.frame);
    const tick = () => {
      const cur = getState();
      if (!cur.playing) {
        stop();
        return;
      }
      const bounds = getBounds();
      const fps = cur.nodeMeta?.composition?.fps || 30;
      const now = clock && clock.useAudio && audioCtx ? audioCtx.currentTime : performance.now() / 1000;
      const elapsed = Math.max(0, now - (clock ? clock.startSec : now));
      let next = Math.round((clock ? clock.startFrame : cur.frame) + elapsed * fps * speed());
      if (next > bounds.maxF) {
        if (!cur.loop) {
          stop();
          cur.playing = false;
          cur.frame = bounds.maxF;
          sendWs({ type: "pause", frame: bounds.maxF });
          settle();
          if (typeof onPlayhead === "function") onPlayhead(bounds.maxF);
          return;
        }
        next = bounds.minF;
        clock = { startSec: now, startFrame: bounds.minF, useAudio: clock?.useAudio === true };
        if (audioSource) void startAudio(cur, bounds.minF);
      }
      next = Math.max(bounds.minF, Math.min(bounds.maxF, next));
      if (next !== displayFrame) {
        displayFrame = next;
        cur.frame = next;
        requestDraft(next);
        if (typeof onPlayhead === "function") onPlayhead(next);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  }

  function seekDraft(frame) {
    const cur = getState();
    cur.frame = frame;
    displayFrame = frame;
    requestDraft(frame);
  }

  function dispose() {
    stop();
    if (audioCtx && typeof audioCtx.close === "function") {
      void audioCtx.close().catch(() => {});
      audioCtx = null;
      audioGain = null;
      decodedAudioBuf = null;
      cachedAudioKey = null;
    }
  }

  return { start, stop, settle, notify, seekDraft, updateGain, dispose };
}
