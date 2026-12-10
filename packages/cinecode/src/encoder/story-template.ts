import { buildStoryPlayerScript } from "./story-script.js";

export interface StoryClipSummary {
  readonly id?: string;
  readonly type: string;
  readonly name?: string;
  readonly startSec: number;
  readonly endSec: number;
  readonly opacity?: number;
  readonly color?: string;
  readonly label?: string;
  readonly x?: number;
  readonly y?: number;
  readonly width?: number;
  readonly height?: number;
}

export interface StoryTrackSummary {
  readonly name: string;
  readonly kind: string;
  readonly clips: readonly StoryClipSummary[];
}

export interface StoryFramePoster {
  readonly index: number;
  readonly pngDataUrl: string;
}

export interface StoryTemplatePayload {
  readonly title: string;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly totalFrames: number;
  readonly background: string;
  readonly author?: string;
  readonly watermarkText?: string;
  readonly tracks: readonly StoryTrackSummary[];
  readonly frames: readonly StoryFramePoster[];
  readonly audioWavDataUrl?: string;
  readonly scene3dGlbBase64?: string;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function safeJsonScript(value: unknown): string {
  return JSON.stringify(value).replaceAll("<", "\\u003c");
}

/** Render a self-contained offline HTML5 review story document. */
export function renderStoryDocument(payload: StoryTemplatePayload): string {
  const titleEscaped = escapeHtml(payload.title);
  const authorBadge = payload.author ? ` | ${escapeHtml(payload.author)}` : "";
  const audioMarkup = payload.audioWavDataUrl
    ? `<div class="audio-wrap"><audio id="storyAudio" controls preload="auto" src="${payload.audioWavDataUrl}"></audio></div>`
    : "";

  return [
    "<!DOCTYPE html>",
    '<html lang="en">',
    "<head>",
    '  <meta charset="UTF-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1.0">',
    `  <title>${titleEscaped}</title>`,
    "  <style>",
    "    * { box-sizing: border-box; margin: 0; padding: 0; }",
    '    body { background: #0f1117; color: #e2e8f0; font-family: system-ui, -apple-system, sans-serif; display: flex; flex-direction: column; height: 100vh; overflow: hidden; }',
    "    header { height: 48px; background: #1a202c; border-bottom: 1px solid #2d3748; display: flex; align-items: center; justify-content: space-between; padding: 0 16px; font-size: 14px; font-weight: 600; }",
    "    .badge { background: #2563eb; color: #fff; padding: 2px 8px; border-radius: 4px; font-size: 11px; margin-left: 8px; }",
    "    main { flex: 1; display: flex; overflow: hidden; }",
    "    .stage { flex: 1; display: flex; align-items: center; justify-content: center; background: #0a0c10; position: relative; padding: 16px; }",
    "    canvas { max-width: 100%; max-height: 100%; box-shadow: 0 10px 30px rgba(0,0,0,0.7); border: 1px solid #2d3748; border-radius: 4px; cursor: crosshair; }",
    "    .sidebar { width: 320px; background: #141824; border-left: 1px solid #2d3748; display: flex; flex-direction: column; overflow-y: auto; }",
    "    .sidebar h3 { padding: 12px 16px; font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase; color: #94a3b8; border-bottom: 1px solid #2d3748; }",
    "    .track-list, .comment-list { padding: 8px 16px; display: flex; flex-direction: column; gap: 6px; }",
    "    .track-item { display: flex; align-items: center; justify-content: space-between; padding: 4px 0; font-size: 13px; cursor: pointer; }",
    "    .comment-item { background: #1e293b; color: #e2e8f0; border: 1px solid #334155; border-radius: 4px; padding: 6px 8px; font-size: 12px; text-align: left; cursor: pointer; }",
    "    .audio-wrap { padding: 8px 16px; border-bottom: 1px solid #2d3748; }",
    "    .audio-wrap audio { width: 100%; height: 32px; }",
    "    .controls { height: 84px; background: #1a202c; border-top: 1px solid #2d3748; display: flex; flex-direction: column; padding: 8px 16px; justify-content: center; gap: 8px; }",
    "    .timeline { width: 100%; height: 6px; accent-color: #38bdf8; cursor: pointer; }",
    "    .playback-bar { display: flex; align-items: center; justify-content: space-between; font-size: 13px; color: #94a3b8; }",
    "    .btn { background: #2563eb; color: #fff; border: none; padding: 5px 12px; border-radius: 4px; cursor: pointer; font-size: 12px; margin-right: 6px; }",
    "    .btn:hover { background: #3b82f6; }",
    "  </style>",
    "</head>",
    "<body>",
    "  <header>",
    `    <div><span>${titleEscaped}</span><span class="badge">Cinecode Story</span></div>`,
    `    <div>${payload.width}x${payload.height} @ ${payload.fps}fps${authorBadge}</div>`,
    "  </header>",
    "  <main>",
    '    <div class="stage" id="stage">',
    `      <canvas id="viewCanvas" width="${payload.width}" height="${payload.height}"></canvas>`,
    `      <canvas id="glCanvas" width="${payload.width}" height="${payload.height}" hidden></canvas>`,
    "    </div>",
    '    <aside class="sidebar">',
    audioMarkup,
    "      <h3>Tracks &amp; Layers</h3>",
    '      <div class="track-list" id="trackList"></div>',
    "      <h3>Review Pins</h3>",
    '      <div class="comment-list" id="commentList"></div>',
    "    </aside>",
    "  </main>",
    '  <div class="controls">',
    `    <input type="range" class="timeline" id="scrubber" min="0" max="${Math.max(0, payload.totalFrames - 1)}" value="0">`,
    '    <div class="playback-bar">',
    '      <div><button class="btn" id="playBtn">Play</button><button class="btn" id="view3dBtn" hidden>3D Orbit</button><span id="timecode" style="font-family:monospace;">0.00s</span></div>',
    `      <div>${payload.tracks.length} track(s)</div>`,
    "    </div>",
    "  </div>",
    `  <script type="application/json" id="cinecode-story-data">${safeJsonScript(payload)}</script>`,
    `  <script>${buildStoryPlayerScript()}</script>`,
    "</body>",
    "</html>",
  ].join("\n");
}
