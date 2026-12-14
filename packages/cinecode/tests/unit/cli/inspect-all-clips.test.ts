import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { runCli } from "../../../dist/esm/cli/program.js";

const ALL_CLIPS_COMPOSITION = `
export default {
  name: "all-clips-demo",
  width: 1280,
  height: 720,
  fps: 30,
  duration: 5,
  background: "#0f172a",
  audio: { sampleRate: 48000, channels: 2 },
  rootTimeline: {
    tracks: [
      {
        kind: "visual",
        clips: [
          { type: "model3d", src: "hero.glb", start: 0, duration: 2, camera: { orbit: true, radius: 4 }, lighting: { ambient: { intensity: 0.4 } }, materialOverrides: [{ slotName: "body", color: "#38bdf8" }] },
          { type: "canvas", id: "proc-bg", start: 0, duration: 2, width: 1280, height: 720, seed: 7 },
          { type: "svg", content: "<svg viewBox='0 0 10 10'></svg>", start: 0, duration: 1, width: 100, height: 100 },
          { type: "particle", params: { emitRate: 12, lifetime: 1.5, sizeStart: 4, colorStart: "#fff" }, seed: 9, start: 1, duration: 2 },
          { type: "dataViz", chartType: "bar", data: [10, 20, 30], xAxisLabel: "X", yAxisLabel: "Y", start: 0, duration: 2 },
          { type: "audioVisualizer", trackRef: "sfx", vizType: "bars", barCount: 16, start: 0, duration: 2 },
          { type: "gradient-mesh", gridCols: 2, gridRows: 2, anchors: [{ x: 0, y: 0, color: "#000" }, { x: 1, y: 1, color: "#fff" }], start: 0, duration: 2 },
          { type: "text3d", content: "3D Title", fontSize: 64, extrusionDepth: 12, bevel: true, start: 2, duration: 2 },
          { type: "multiCamera", src: "stage.glb", cameras: { camA: { position: [0, 1, 5] }, camB: { position: [2, 2, 4] } }, switches: [{ timestampSeconds: 1, targetCameraId: "camB", transitionType: "cut" }], defaultCameraId: "camA", start: 2, duration: 3 },
          { type: "noise", params: { kind: "simplex", dimensions: 2, scale: 0.05 }, start: 0, duration: 1 },
          { type: "sticker", emoji: "✨", size: 48, start: 0, duration: 1 }
        ]
      },
      {
        kind: "audio",
        clips: [
          { type: "sound", ref: "chime", start: 0, duration: 1, volume: 0.8 },
          { type: "tts", text: "Hello world", engine: "system", start: 1, duration: 2 }
        ]
      }
    ]
  }
};
`;

test("inspect reports metadata, 3D materials, audio buses, and deep graph across all clip types", async () => {
  const root = mkdtempSync(join(tmpdir(), "cinecode-inspect-clips-"));
  const compPath = join(root, "src", "all-clips.ts");
  try {
    mkdirSync(join(root, "src"), { recursive: true });
    mkdirSync(join(root, "media"), { recursive: true });
    writeFileSync(join(root, "cinecode.config.ts"), 'export default { schemaVersion: 2, video: { width: 1280, height: 720, fps: 30 } };\n');
    writeFileSync(compPath, ALL_CLIPS_COMPOSITION, "utf8");

    const out: string[] = [];
    const err: string[] = [];
    const code = await runCli(["node", "cinecode", "inspect", "--root", root, "--file", compPath, "--json"], {
      stdout: (s) => out.push(s),
      stderr: (s) => err.push(s),
    });
    assert.equal(code, 0, err.join(""));
    const env = JSON.parse(out.join(""));
    assert.equal(env.ok, true);
    assert.equal(env.result.composition, "all-clips-demo");

    const expectedTypes = [
      "model3d",
      "canvas",
      "svg",
      "particle",
      "dataViz",
      "audioVisualizer",
      "gradient-mesh",
      "text3d",
      "multiCamera",
      "noise",
      "sticker",
      "sound",
      "tts",
    ];
    for (const t of expectedTypes) {
      assert.ok((env.result.clipInventory.byType[t] ?? 0) >= 1, `missing clipInventory count for ${t}`);
      assert.ok(env.result.clips.some((c: { type: string }) => c.type === t), `missing serialized clip for ${t}`);
    }

    assert.equal(env.result.materials3d.modelCount, 1);
    assert.equal(env.result.materials3d.text3dCount, 1);
    assert.equal(env.result.materials3d.multiCameraCount, 1);
    assert.equal(env.result.materials3d.cameras, 3);
    assert.equal(env.result.materials3d.materialOverrides, 1);
    assert.equal(env.result.audioBuses.trackCount, 1);
    assert.equal(env.result.audioBuses.soundClipCount, 1);
    assert.equal(env.result.audioBuses.ttsClipCount, 1);

    const outDeep: string[] = [];
    const codeDeep = await runCli(["node", "cinecode", "inspect", "--root", root, "--file", compPath, "--deep", "--format", "mermaid", "--json"], {
      stdout: (s) => outDeep.push(s),
      stderr: () => {},
    });
    assert.equal(codeDeep, 0);
    const envDeep = JSON.parse(outDeep.join(""));
    assert.equal(envDeep.ok, true);
    assert.match(envDeep.result.graph, /graph LR/);
    assert.match(envDeep.result.graph, /MODEL3D:/);
    assert.match(envDeep.result.graph, /MULTICAMERA:/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
