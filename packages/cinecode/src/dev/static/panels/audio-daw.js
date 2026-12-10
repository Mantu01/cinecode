import { btn, clear, el, kvRow, triggerDownload } from "./dom.js";

// Audio DAW panel: waveform + FFT spectrum canvas, LUFS/dBTP meter & stem controls
export function createAudioDawController({ subpanelEl, emptyEl, frameEl, sendWs, onOpenExport }) {
  let active = false;
  let playing = false;
  let bpm = 120;
  let waveform = null;
  let audioCtx = null;
  let analyser = null;
  let gainNode = null;
  let source = null;
  let audioBuf = null;
  let rafId = null;
  let lufsShort = -Infinity;
  let truePeakDb = -Infinity;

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
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function computeStaticLoudness(buffer) {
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
    lufsShort = rms > 1e-6 ? -0.691 + 20 * Math.log10(rms) : -70;
    truePeakDb = peak > 1e-6 ? 20 * Math.log10(peak) : -70;
  }

  function drawDawCanvases(waveCanvas, fftCanvas) {
    const wCtx = waveCanvas.getContext("2d");
    if (wCtx) {
      const w = Math.max(200, waveCanvas.clientWidth || 400);
      const h = 96;
      waveCanvas.width = w;
      waveCanvas.height = h;
      wCtx.fillStyle = "#0a0c10";
      wCtx.fillRect(0, 0, w, h);
      const peaks = waveform?.peaks || [];
      const dur = Math.max(0.01, waveform?.duration || 1);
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
    }

    const fCtx = fftCanvas.getContext("2d");
    if (fCtx) {
      const w = Math.max(160, fftCanvas.clientWidth || 240);
      const h = 96;
      fftCanvas.width = w;
      fftCanvas.height = h;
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
      if (!audioBuf) {
        const res = await fetch(`/api/studio/nodes/${encodeURIComponent(state.selected.id)}/audio.wav`);
        if (!res.ok) return;
        audioBuf = await audioCtx.decodeAudioData(await res.arrayBuffer());
        computeStaticLoudness(audioBuf);
      }
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 128;
      gainNode = audioCtx.createGain();
      source = audioCtx.createBufferSource();
      source.buffer = audioBuf;
      source.connect(analyser);
      analyser.connect(gainNode);
      gainNode.connect(audioCtx.destination);
      source.onended = () => { playing = false; };
      source.start(0);
      playing = true;
      const tick = () => {
        if (!active || !playing) return;
        drawDawCanvases(waveCanvas, fftCanvas);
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
    const bar = el("div", "chrome-group");
    bar.appendChild(btn(playing ? "Stop Audio" : "Play Audio", "Play/stop WebAudio stream", () => void togglePlay(state, waveCanvas, fftCanvas), playing ? "active" : ""));

    const bpmInput = el("input");
    bpmInput.type = "number";
    bpmInput.min = "30";
    bpmInput.max = "300";
    bpmInput.value = String(bpm);
    bpmInput.title = "Beat grid BPM";
    bpmInput.addEventListener("change", () => { bpm = Number(bpmInput.value) || 120; drawDawCanvases(waveCanvas, fftCanvas); });
    bar.append(el("span", "kv-key", "BPM"), bpmInput);

    const lufsText = Number.isFinite(lufsShort) ? `${lufsShort.toFixed(1)} LUFS` : "- LUFS";
    const peakText = Number.isFinite(truePeakDb) ? `${truePeakDb.toFixed(1)} dBTP` : "- dBTP";
    bar.appendChild(el("span", "badge final", `Loudness: ${lufsText} | Peak: ${peakText}`));

    if (state.selected) {
      bar.appendChild(btn("Export WAV", "Download WAV audio", () => {
        triggerDownload(`${state.selected.id}.wav`, `/api/studio/nodes/${encodeURIComponent(state.selected.id)}/audio.wav`);
      }));
      if (!state.readOnly) {
        bar.appendChild(btn("Export MP3/FLAC...", "Open Studio export modal", () => onOpenExport("wav")));
      }
    }
    subpanelEl.appendChild(bar);

    const canvases = el("div", "daw-canvases");
    canvases.append(waveCanvas, fftCanvas);
    subpanelEl.appendChild(canvases);

    const audioTracks = (state.nodeMeta?.tracks || []).filter((t) => t.kind === "audio");
    if (audioTracks.length > 0 && !state.readOnly) {
      const stemRow = el("div", "chrome-group");
      stemRow.appendChild(el("span", "kv-key", "Stems:"));
      for (const track of audioTracks) {
        const tid = track.id || track.name;
        stemRow.appendChild(btn(`Solo ${tid}`, "Solo audio stem", () => sendWs({ type: "layer:solo", targetId: tid, solo: true })));
        stemRow.appendChild(btn(`Mute ${tid}`, "Mute audio stem", () => sendWs({ type: "layer:mute", targetId: tid, muted: !track.muted })));
      }
      subpanelEl.appendChild(stemRow);
    }
    if (waveform) subpanelEl.appendChild(kvRow("SampleRate / Dur", `${waveform.sampleRate} Hz / ${Number(waveform.duration || 0).toFixed(2)}s`));
    requestAnimationFrame(() => drawDawCanvases(waveCanvas, fftCanvas));
  }

  async function activate(state, audioOnly) {
    active = true;
    stopPlayback();
    audioBuf = null;
    if (audioOnly) {
      frameEl.hidden = true;
      emptyEl.style.display = "block";
      emptyEl.textContent = `Audio DAW: ${state.selected?.name || state.selected?.id}`;
    }
    if (state.selected) {
      try {
        const res = await fetch(`/api/studio/nodes/${encodeURIComponent(state.selected.id)}/waveform?buckets=512`);
        if (res.ok) waveform = await res.json();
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
