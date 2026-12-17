import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { getDefaultConfig } from "../../../dist/esm/config/schema.js";
import type { Composition } from "../../../dist/esm/core/types/index.js";
import type { ManifestProject } from "../../../dist/esm/manifest/index.js";
import { computeStudioCapabilities } from "../../../dist/esm/dev/capabilities.js";
import { ModuleGraph } from "../../../dist/esm/dev/module-graph.js";

function makeComp(name: string, clips: readonly Record<string, unknown>[]): Composition {
  return {
    name,
    width: 1280,
    height: 720,
    fps: 30,
    duration: 2,
    background: "#000000",
    audio: { sampleRate: 48000, channels: 2, masterVolume: 1 },
    rootTimeline: {
      tracks: [{ name: "main", kind: "visual", clips: clips as never[] }],
    },
  };
}

test("ModuleGraph & StudioCapabilities classify 3d, vector, audio, canvas, cel & pdf", () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "cinecode-caps-")));
  mkdirSync(join(dir, "src"), { recursive: true });
  mkdirSync(join(dir, "media"), { recursive: true });

  try {
    writeFileSync(join(dir, "src", "scene3d.ts"), 'export default { model3d: () => {} };\n');
    writeFileSync(join(dir, "src", "vector.ts"), 'export default { svg: () => {} };\n');
    writeFileSync(join(dir, "src", "cel.ts"), 'export default { cel: () => {} };\n');
    writeFileSync(join(dir, "src", "procedural.ts"), 'export default { canvas: () => {} };\n');
    writeFileSync(join(dir, "src", "soundtrack.ts"), 'export default { audio: () => {} };\n');

    const config = getDefaultConfig();
    const project: ManifestProject = {
      rootDir: dir,
      entryPath: join(dir, "main.ts"),
      config,
      hasManifest: true,
      manifest: {
        audio: [{ id: "bgm", name: "BGM", file: "./src/soundtrack.ts" }],
        scenes: [
          { id: "hero3d", name: "Hero 3D", file: "./src/scene3d.ts" },
          { id: "logoSvg", name: "Logo Vector", file: "./src/vector.ts" },
          { id: "celAnim", name: "Cel Anim", file: "./src/cel.ts" },
          { id: "procCanvas", name: "Procedural", file: "./src/procedural.ts" },
        ],
        timelines: [
          { id: "deck", name: "Deck PDF", format: "pdf", sceneRefs: ["hero3d", "logoSvg"] },
        ],
      },
    };

    const comps = new Map<string, Composition>([
      ["hero3d", makeComp("hero3d", [{ type: "model3d", src: "hero.glb", start: 0, duration: 2 }])],
      ["logoSvg", makeComp("logoSvg", [{ type: "svg", content: "<svg/>", start: 0, duration: 2 }])],
      ["celAnim", makeComp("celAnim", [{ type: "cel", frames: [{ type: "shape", shape: "ellipse", width: 20, height: 20, fill: "#fff" }], start: 0, duration: 2 }])],
      ["procCanvas", makeComp("procCanvas", [{ type: "canvas", id: "gen", start: 0, duration: 2 }])],
      [
        "deck",
        makeComp("deck", [
          { type: "model3d", src: "hero.glb", start: 0, duration: 1 },
          { type: "svg", content: "<svg/>", start: 1, duration: 1 },
          { type: "cel", frames: [{ type: "shape", shape: "ellipse", width: 20, height: 20, fill: "#fff" }], start: 0, duration: 1 },
          { type: "canvas", id: "gen", start: 0, duration: 1 },
        ]),
      ],
    ]);

    const graph = new ModuleGraph(project, dir, comps);
    assert.equal(graph.get("hero3d")?.kind, "3d");
    assert.equal(graph.get("hero3d")?.manifestKind, "scene");
    assert.equal(graph.get("logoSvg")?.kind, "vector");
    assert.equal(graph.get("celAnim")?.kind, "scene");
    assert.equal(graph.get("celAnim")?.primaryMode, "anime-2d");
    assert.equal(graph.get("procCanvas")?.kind, "scene");
    assert.equal(graph.get("deck")?.kind, "document");
    assert.equal(graph.get("deck")?.manifestKind, "timeline");
    assert.equal(graph.get("bgm")?.kind, "audio");

    // Backward-compatible manifestKind queries still return all scenes/timelines/audio
    assert.equal(graph.getByKind("scene").length, 4);
    assert.equal(graph.getByKind("timeline").length, 1);
    assert.equal(graph.getByKind("audio").length, 1);

    const caps = computeStudioCapabilities(project, comps);
    assert.equal(caps.has3d, true);
    assert.equal(caps.hasVector, true);
    assert.equal(caps.hasAnime2d, true);
    assert.equal(caps.hasAudio, true);
    assert.equal(caps.hasCanvas, true);
    assert.equal(caps.hasPdf, true);
    assert.ok(caps.workspaces.includes("3d"));
    assert.ok(caps.workspaces.includes("graphic"));
    assert.ok(caps.workspaces.includes("anime-2d"));
    assert.ok(caps.workspaces.includes("audio"));
    assert.ok(caps.workspaces.includes("document"));
    assert.ok(caps.outputFormats.includes("pdf"));
    assert.ok((caps.clipCountsByType.model3d ?? 0) >= 1);
    assert.ok((caps.clipCountsByType.svg ?? 0) >= 1);
    assert.ok((caps.clipCountsByType.cel ?? 0) >= 1);
    assert.ok((caps.clipCountsByType.canvas ?? 0) >= 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("StudioCapabilities detects singleStill, outputs, chapters, subtitles, text3d & multiCamera", () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "cinecode-caps-")));
  mkdirSync(join(dir, "src"), { recursive: true });
  try {
    writeFileSync(join(dir, "src", "still.ts"), "export default {};\n");
    writeFileSync(join(dir, "src", "stage3d.ts"), "export default {};\n");
    const config = getDefaultConfig();
    const project: ManifestProject = {
      rootDir: dir,
      entryPath: join(dir, "main.ts"),
      config,
      hasManifest: true,
      manifest: {
        images: [{ id: "poster", name: "Poster Image", file: "./src/still.ts", format: "png" }],
        scenes: [{ id: "cam3d", name: "MultiCam 3D", file: "./src/stage3d.ts" }],
      },
    };
    const stillComp: Composition = {
      ...makeComp("poster", [{ type: "svg", content: "<svg/>", start: 0, duration: 1 / 30 }]),
      duration: 1 / 30,
      outputs: [{ path: "poster.svg", format: "svg" }],
    };
    const multiComp: Composition = {
      ...makeComp("cam3d", [
        { type: "multiCamera", src: "rig.glb", cameras: { main: {}, side: {} }, start: 0, duration: 2 },
        { type: "text3d", content: "3D", fontSize: 48, start: 0, duration: 2 },
        { type: "subtitle", text: "Hello", start: 0, duration: 2 },
      ]),
      chapters: [{ time: 0, title: "Intro" }],
      outputs: [{ path: "cam3d.mp4", format: "mp4" }],
    };
    const graph = new ModuleGraph(project, dir, new Map([["poster", stillComp], ["cam3d", multiComp]]));
    const posterNode = graph.get("poster");
    const camNode = graph.get("cam3d");
    assert.equal(posterNode?.capabilities?.isSingleStill, true);
    assert.equal(camNode?.capabilities?.isSingleStill, false);
    assert.equal(camNode?.capabilities?.hasMultiCamera, true);
    assert.equal(camNode?.capabilities?.hasText3d, true);
    assert.equal(camNode?.capabilities?.hasSubtitles, true);
    assert.equal(camNode?.capabilities?.chapters.length, 1);
    assert.ok((camNode?.capabilities?.outputs.length ?? 0) >= 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
