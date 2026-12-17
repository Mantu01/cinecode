// Deterministic timecode, subtitle cue and ruler canvas helpers shared by the NLE panel

export function formatTimecode(frame, fps) {
  const safeFps = Math.max(1, fps || 30);
  const totalSec = Math.floor(frame / safeFps);
  const ff = Math.floor(frame % safeFps);
  const ss = totalSec % 60;
  const mm = Math.floor(totalSec / 60) % 60;
  const hh = Math.floor(totalSec / 3600);
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)}`;
}

export function activeSubtitleForClip(clip, sec) {
  if (Array.isArray(clip.cues) && clip.cues.length > 0) {
    const matches = clip.cues.filter((q) => sec >= q.startTime && sec <= q.endTime);
    if (matches.length > 0) return matches.map((m) => m.text).join(" / ");
    return clip.cues[0].text;
  }
  return clip.text || clip.name || "Subtitle";
}

export function subtitleLineFor(state, showSubtitles) {
  if (!showSubtitles) return "";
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
  return active.length > 0 ? active.join(" | ") : `TC ${formatTimecode(state.frame, fps)}`;
}

export function drawRuler(canvas, scrollWrap, options) {
  if (!canvas) return;
  const { zoomPx, span, currentFrame, scrubbing } = options;
  const inFrame = options.inFrame ?? 0;
  const outFrame = options.outFrame ?? null;
  const totalFrames = Math.max(1, span);
  const viewW = Math.max(320, scrollWrap?.clientWidth || canvas.clientWidth || 640);
  const width = Math.max(viewW, Math.round(totalFrames * zoomPx));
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
  for (let f = 0; f <= totalFrames; f += step) {
    const x = Math.round((f / totalFrames) * width);
    ctx.beginPath();
    ctx.moveTo(x, 16);
    ctx.lineTo(x, 28);
    ctx.stroke();
    ctx.fillText(String(f), x + 2, 12);
  }
  if (outFrame !== null && outFrame > inFrame) {
    const x1 = (inFrame / totalFrames) * width;
    const x2 = (outFrame / totalFrames) * width;
    ctx.fillStyle = "rgba(56, 189, 248, 0.18)";
    ctx.fillRect(x1, 0, Math.max(2, x2 - x1), 28);
  }
  const px = Math.round((Math.min(totalFrames, currentFrame) / totalFrames) * width);
  ctx.strokeStyle = "#f5b544";
  ctx.beginPath();
  ctx.moveTo(px, 0);
  ctx.lineTo(px, 28);
  ctx.stroke();
  if (scrollWrap && width > viewW && !scrubbing) {
    const targetScroll = Math.max(0, px - Math.floor(viewW / 2));
    if (Math.abs(scrollWrap.scrollLeft - targetScroll) > viewW * 0.35) scrollWrap.scrollLeft = targetScroll;
  }
}
