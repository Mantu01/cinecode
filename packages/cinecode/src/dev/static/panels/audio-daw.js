import { btn, clear, el, kvRow, triggerDownload } from "./dom.js";

// Audio DAW panel: upfront LUFS/dBTP meters, click-to-scrub & loop selection, stem controls & real streaming exports
export function createAudioDawController({ subpanelEl, emptyEl, frameEl, sendWs, onSeekFrame }) {
  let active = false;
  let playing = false;
  let bpm = 120;
  let waveform = null;
  let audioCtx = null;
  let analyser = null;
  let gainNode = null;
  let source = null;
  let audioBuf = null;
  let audioBufKey = null;
  let rafId = null;
  let lufsIntegrated = null;
  let lufsShort = null;
  let truePeakDb = null;
  let loopStartSec = null;
  let loopEndSec = null;
  let busGains = new Map();

  function stopPlayback() {
    playing = false;
    if (source) {
      try {
        source.stop();
      // Note: handled: node may already be stopped
      } catch {
        // ignore
      }
      source = null;
    }
    if (rafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function computeFallbackLoudness(buffer) {
    if (!buffer) return;
    let sumSq = 0;
    let peak = 0;
    let count = 0;
    for (let ch = 0; ch < buffer.numberOfChannels; ch += 1) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < data.length; i += 1) {
        const s = data[i];
        const abs = Math.abs(s);
        if (abs > peak) peak = abs;
        sumSq += s * s;
        count += 1;
      }
    }
    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
    if (!Number.isFinite(lufsShort)) lufsShort = rms > 1e-6 ? -0.691 + 20 * Math.log10(rms) : -70;
    if (!Number.isFinite(lufsIntegrated)) lufsIntegrated = lufsShort;
    if (!Number.isFinite(truePeakDb)) truePeakDb = peak > 1e-6 ? 20 * Math.log10(peak) : -70;
  }

  function drawDawCanvases(waveCanvas, fftCanvas, state) {
    const wCtx = waveCanvas.getContext("2d");
    if (wCtx) {
      const w = Math.max(200, waveCanvas.clientWidth || 400);
      const h = 96;
      if (waveCanvas.width !== w) waveCanvas.width = w;
      if (waveCanvas.height !== h) waveCanvas.height = h;
      wCtx.fillStyle = "#0a0c10";
      wCtx.fillRect(0, 0, w, h);
      const peaks = waveform?.peaks || [];
      const dur = Math.max(0.01, waveform?.duration || 1);
      if (loopStartSec !== null && loopEndSec !== null && loopEndSec > loopStartSec) {
        const x1 = (loopStartSec / dur) * w;
        const x2 = (loopEndSec / dur) * w;
        wCtx.fillStyle = "rgba(56, 189, 248, 0.18)";
        wCtx.fillRect(x1, 0, Math.max(2, x2 - x1), h);
      }
      const beatSec = 60 / Math.max(20, bpm);
      wCtx.strokeStyle = "rgba(255,255,255,0.08)";
      for (let t = 0; t < dur; t += beatSec) {
        const bx = Math.round((t / dur) * w);
        wCtx.beginPath(); wCtx.moveTo(bx, 0); wCtx.lineTo(bx, h); wCtx.stroke();
      }
      wCtx.fillStyle = "#38bdf8";
      const barW = Math.max(1, w / Math.max(1, peaks.length));
      for (let i = 0; i < peaks.length; i += 1) {
        const amp = Math.min(1, peaks[i]) * (h * 0.45);
        wCtx.fillRect(i * barW, h / 2 - amp, Math.max(1, barW - 0.5), Math.max(1, amp * 2));
      }
      const fps = state?.nodeMeta?.composition?.fps || 30;
      const playSec = (state?.frame || 0) / fps;
      const px = Math.round((Math.min(dur, playSec) / dur) * w);
      wCtx.strokeStyle = "#f5b544";
      wCtx.beginPath(); wCtx.moveTo(px, 0); wCtx.lineTo(px, h); wCtx.stroke();
    }

    const fCtx = fftCanvas.getContext("2d");
    if (fCtx) {
      const w = Math.max(160, fftCanvas.clientWidth || 240);
      const h = 96;
      if (fftCanvas.width !== w) fftCanvas.width = w;
      if (fftCanvas.height !== h) fftCanvas.height = h;
      fCtx.fillStyle = "#0a0c10";
      fCtx.fillRect(0, 0, w, h);
      if (analyser) {
        const bins = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(bins);
        const bw = Math.max(1, w / bins.length);
        fCtx.fillStyle = "#f5b544";
        for (let i = 0; i < bins.length; i += 1) {
          const v = (bins[i] / 255) * (h - 6);
          fCtx.fillRect(i * bw, h - v, Math.max(1, bw - 0.5), v);
        }
      }
    }
  }

  async function togglePlay(state, waveCanvas, fftCanvas) {
    if (playing) {
      stopPlayback();
      render(state);
      return;
    }
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx || !state.selected) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === "suspended") await audioCtx.resume();
      const bufKey = `${state.selected.id}:${state.graphRevision || 0}`;
      if (!audioBuf || audioBufKey !== bufKey) {
        const res = await fetch(`/api/studio/nodes/${encodeURIComponent(state.selected.id)}/audio.wav`);
        if (!res.ok) return;
        audioBuf = await audioCtx.decodeAudioData(await res.arrayBuffer());
        audioBufKey = bufKey;
        computeFallbackLoudness(audioBuf);
      }
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 128;
      gainNode = audioCtx.createGain();
      source = audioCtx.createBufferSource();
      source.buffer = audioBuf;
      source.connect(analyser);
      analyser.connect(gainNode);
      gainNode.connect(audioCtx.destination);
      const hasLoop = loopStartSec !== null && loopEndSec !== null && loopEndSec > loopStartSec;
      source.loop = hasLoop;
      if (hasLoop) { source.loopStart = loopStartSec; source.loopEnd = loopEndSec; }
      source.onended = () => { playing = false; };
      const fps = state.nodeMeta?.composition?.fps || 30;
      const offset = hasLoop ? loopStartSec : Math.min(audioBuf.duration, (state.frame || 0) / fps);
      source.start(0, Math.max(0, offset));
      playing = true;
      const tick = () => {
        if (!active || !playing) return;
        drawDawCanvases(waveCanvas, fftCanvas, state);
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
      render(state);
    // Note: handled: WebAudio decode may be blocked if unsupported
    } catch {
      stopPlayback();
    }
  }

  function render(state) {
    if (!active) return;
    subpanelEl.hidden = false;
    clear(subpanelEl);

    const waveCanvas = el("canvas", "daw-canvas");
    const fftCanvas = el("canvas", "daw-canvas");
    const dur = Math.max(0.01, waveform?.duration || state.nodeMeta?.composition?.duration || 1);
    const fps = state.nodeMeta?.composition?.fps || 30;
    let dragStart = null;
    waveCanvas.addEventListener("pointerdown", (ev) => {
      const rect = waveCanvas.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
      dragStart = ratio * dur;
      onSeekFrame?.(Math.round(dragStart * fps));
    });
    waveCanvas.addEventListener("pointerup", (ev) => {
      if (dragStart === null) return;
      const rect = waveCanvas.getBoundingClientRect();
      const endSec = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width))) * dur;
      if (Math.abs(endSec - dragStart) > 0.05) {
        loopStartSec = Math.min(dragStart, endSec);
        loopEndSec = Math.max(dragStart, endSec);
      } else {
        loopStartSec = null;
        loopEndSec = null;
      }
      dragStart = null;
      drawDawCanvases(waveCanvas, fftCanvas, state);
    });

    const bar = el("div", "chrome-group");
    bar.appendChild(btn(playing ? "Stop Audio" : "Play Audio", "Play/stop WebAudio stream", () => void togglePlay(state, waveCanvas, fftCanvas), playing ? "active" : ""));

    const bpmInput = el("input");
    bpmInput.type = "number";
    bpmInput.min = "30";
    bpmInput.max = "300";
    bpmInput.value = String(bpm);
    bpmInput.title = "Beat grid BPM";
    bpmInput.addEventListener("change", () => { bpm = Number(bpmInput.value) || 120; drawDawCanvases(waveCanvas, fftCanvas, state); });
    bar.append(el("span", "kv-key", "BPM"), bpmInput);

    const intText = Number.isFinite(lufsIntegrated) ? `${Number(lufsIntegrated).toFixed(1)} LUFS` : "- LUFS";
    const shortText = Number.isFinite(lufsShort) ? `${Number(lufsShort).toFixed(1)} ST` : "- ST";
    const peakText = Number.isFinite(truePeakDb) ? `${Number(truePeakDb).toFixed(1)} dBTP` : "- dBTP";
    bar.appendChild(el("span", "badge final", `Int: ${intText} | ${shortText} | Peak: ${peakText}`));

    if (state.selected) {
      const nid = encodeURIComponent(state.selected.id);
      const q = loopStartSec !== null && loopEndSec !== null ? `&start=${loopStartSec.toFixed(3)}&duration=${(loopEndSec - loopStartSec).toFixed(3)}` : "";
      for (const fmt of ["wav", "mp3", "flac"]) {
        bar.appendChild(btn(`Export ${fmt.toUpperCase()}`, `Stream download ${fmt.toUpperCase()} audio`, () => {
          triggerDownload(`${state.selected.id}.${fmt}`, `/api/studio/export/stream?target=${nid}&format=${fmt}${q}`);
        }));
      }
    }
    subpanelEl.appendChild(bar);

    const canvases = el("div", "daw-canvases");
    canvases.append(waveCanvas, fftCanvas);
    subpanelEl.appendChild(canvases);

    const audioTracks = (state.nodeMeta?.tracks || []).filter((t) => t.kind === "audio");
    const soloSet = new Set(state.layers?.soloTrackIds || []);
    const mutedSet = new Set(state.layers?.mutedTrackIds || []);
    if (audioTracks.length > 0) {
      const stemRow = el("div", "chrome-group");
      stemRow.appendChild(el("span", "kv-key", "Audio Stems:"));
      for (const track of audioTracks) {
        const tid = track.id || track.name;
        const isSolo = soloSet.has(tid);
        const isMuted = mutedSet.has(tid) || track.muted;
        const gainVal = busGains.get(tid) ?? 1;
        const gainSlider = el("input");
        gainSlider.type = "range";
        gainSlider.min = "0";
        gainSlider.max = "2";
        gainSlider.step = "0.05";
        gainSlider.value = String(gainVal);
        gainSlider.title = `Gain ${tid}`;
        gainSlider.addEventListener("change", () => {
          const g = Number(gainSlider.value);
          busGains.set(tid, g);
          if (gainNode) gainNode.gain.value = g;
          sendWs({ type: "audio:bus", bus: tid, gain: g });
        });
        stemRow.append(
          btn(`S:${tid}`, "Solo audio stem", () => sendWs({ type: "audio:bus", bus: tid, solo: !isSolo }), isSolo ? "active" : ""),
          btn(`M:${tid}`, "Mute audio stem", () => sendWs({ type: "audio:bus", bus: tid, muted: !isMuted }), isMuted ? "active" : ""),
          gainSlider,
        );
      }
      subpanelEl.appendChild(stemRow);
    }
    if (waveform) subpanelEl.appendChild(kvRow("SampleRate / Dur", `${waveform.sampleRate} Hz / ${Number(waveform.duration || 0).toFixed(2)}s`));
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => drawDawCanvases(waveCanvas, fftCanvas, state));
  }

  async function activate(state, audioOnly) {
    active = true;
    stopPlayback();
    audioBuf = null;
    loopStartSec = null;
    loopEndSec = null;
    if (audioOnly) {
      frameEl.hidden = true;
      emptyEl.style.display = "block";
      emptyEl.textContent = `Audio DAW: ${state.selected?.name || state.selected?.id}`;
    }
    if (state.selected) {
      try {
        const res = await fetch(`/api/studio/nodes/${encodeURIComponent(state.selected.id)}/waveform?buckets=512`);
        if (res.ok) {
          waveform = await res.json();
          lufsIntegrated = typeof waveform.integratedLufs === "number" ? waveform.integratedLufs : null;
          lufsShort = typeof waveform.shortTermLufs === "number" ? waveform.shortTermLufs : lufsIntegrated;
          truePeakDb = typeof waveform.truePeakDb === "number" ? waveform.truePeakDb : null;
        }
      // Note: handled: waveform optional
      } catch {
        waveform = null;
      }
    }
    render(state);
  }

  function deactivate() {
    active = false;
    stopPlayback();
  }

  return { activate, deactivate, render };
}
