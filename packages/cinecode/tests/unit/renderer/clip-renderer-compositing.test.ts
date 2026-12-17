import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { drawPath, type PathSegment } from "../../../dist/esm/renderer/shapes/draw.js";
import { createDefaultTransform, type DrawContext } from "../../../dist/esm/renderer/shapes/primitives.js";
import {
  clearSubtitleCache,
  isSubtitleCached,
} from "../../../dist/esm/subtitles/cache.js";
import {
  computeSubtitleDisplay,
} from "../../../dist/esm/subtitles/render.js";
import { validateComposition } from "../../../dist/esm/core/validation/index.js";
import { compileAir } from "../../../dist/esm/ir/compile.js";
import { compose, solid, subtitles } from "../../../dist/esm/authoring/index.js";
import type { Composition } from "../../../dist/esm/core/types/index.js";
import { createSession, renderFrame } from "../../../dist/esm/renderer/engine.js";
import { drawSkeleton, poseSkeleton } from "../../../dist/esm/renderer/skeleton.js";
import { computeClipSourceFrame } from "../../../dist/esm/renderer/frame-math.js";
import { prepareText } from "../../../dist/esm/renderer/text/engine.js";
import { wipe, iris, dissolveByImage } from "../../../dist/esm/transitions/index.js";
import { applyWarp, createWarpGrid, applyWarpDisplacements } from "../../../dist/esm/renderer/warp.js";
import { Model3dRenderer } from "../../../dist/esm/3d/renderer.js";
import { exportGlb } from "../../../dist/esm/3d/export-glb.js";
import { scene3d, box3d } from "../../../dist/esm/3d/scene-builder.js";

function baseComp(tracks: Composition["rootTimeline"]["tracks"], width = 128, height = 96, fps = 30, duration = 2): Composition {
  return {
    name: "render-comp",
    width,
    height,
    fps,
    duration,
    background: "#000000",
    audio: { sampleRate: 48000, channels: 2, masterVolume: 1 },
    rootTimeline: { tracks },
  };
}

function pixelAt(canvas: { getContext(id: "2d"): { getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray } } }, x: number, y: number): [number, number, number, number] {
  const d = canvas.getContext("2d").getImageData(x, y, 1, 1).data;
  return [d[0]!, d[1]!, d[2]!, d[3]!];
}

test("video frame math applies clip start offset so delayed clips start at sourceFrame 0", () => {
  const metadata = { duration: 10, fps: 30, width: 320, height: 180, hasAudio: false };
  const compInfo = { fps: 30, width: 320, height: 180 };
  const startFrames = 60;
  assert.equal(computeClipSourceFrame(60, startFrames, metadata, compInfo, {}), 0);
  assert.equal(computeClipSourceFrame(75, startFrames, metadata, compInfo, {}), 15);
  assert.equal(computeClipSourceFrame(30, startFrames, metadata, compInfo, {}), 0);
});

test("NoiseClip renders procedural animated 3D noise texture with seed determinism", async () => {
  const makeComp = (seed: number) =>
    baseComp([
      {
        name: "noise",
        kind: "visual",
        clips: [
          {
            type: "noise",
            params: { kind: "simplex", dimensions: 3, scale: 16, animationSpeed: 2, seed },
            width: 64,
            height: 64,
            start: 0,
            duration: 2,
          },
        ],
      },
    ], 64, 64);

  const f0 = await renderFrame(makeComp(7), 0, 7);
  const d0 = f0.canvas.getContext("2d").getImageData(0, 0, 64, 64).data;
  const f30 = await renderFrame(makeComp(7), 30, 7);
  const d30 = f30.canvas.getContext("2d").getImageData(0, 0, 64, 64).data;
  const otherSeed = await renderFrame(makeComp(99), 0, 99);
  const dOther = otherSeed.canvas.getContext("2d").getImageData(0, 0, 64, 64).data;

  const nonZero = d0.some((v: number, idx: number) => idx % 4 !== 3 && v > 0);
  assert.ok(nonZero, "noise output must not be blank");
  let diffTime = 0;
  let diffSeed = 0;
  for (let i = 0; i < d0.length; i += 4) {
    if (d0[i] !== d30[i]) diffTime += 1;
    if (d0[i] !== dOther[i]) diffSeed += 1;
  }
  assert.ok(diffTime > 10, "3D animated noise must change over time");
  assert.ok(diffSeed > 10, "different noise seeds must change output");
});

test("TextClip linear gradient fill paints distinct stops across glyphs", () => {
  const canvas = createCanvas(260, 100);
  const ctx = canvas.getContext("2d");
  const prepared = prepareText({
    text: "GRADIENT",
    style: {
      fontFamily: "Cinecode Sans",
      fontWeight: 700,
      fontStyle: "normal",
      fontSize: 48,
      lineHeight: 1.2,
      letterSpacing: 0,
      align: "left",
      fill: {
        type: "linear",
        angle: 0,
        stops: [
          { offset: 0, color: { r: 255, g: 0, b: 0, a: 1 } },
          { offset: 1, color: { r: 0, g: 0, b: 255, a: 1 } },
        ],
      },
    },
  });
  prepared.draw(ctx, 10, 10, 1);
  const data = ctx.getImageData(0, 0, 260, 100).data;
  let maxRedBias = -255;
  let maxBlueBias = -255;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! > 180) {
      maxRedBias = Math.max(maxRedBias, data[i]! - data[i + 2]!);
      maxBlueBias = Math.max(maxBlueBias, data[i + 2]! - data[i]!);
    }
  }
  assert.ok(maxRedBias > 50, `expected strong red stop on left side, got ${maxRedBias}`);
  assert.ok(maxBlueBias > 50, `expected strong blue stop on right side, got ${maxBlueBias}`);
});

test("inline SubtitleClip validates and renders without files; charReveal preserves grapheme clusters; VTT cue styles cache", async () => {
  const doc = compose({ name: "inline-sub", size: [240, 120], fps: 30, duration: 2 }, [
    solid("#111827").for(2),
    subtitles("Hello 👋", { charReveal: true }).for(2),
  ]);
  const comp = compileAir(doc);
  assert.equal(validateComposition(comp).valid, true);
  const rendered = await renderFrame(comp, 30, 0);
  assert.equal(rendered.canvas.width, 240);

  const zwjText = "👨‍👩‍👧‍👦Hi";
  const mid = computeSubtitleDisplay({ id: 1, startTime: 0, endTime: 2, text: zwjText }, 0.5, true);
  assert.equal(mid.displayText, "👨‍👩‍👧‍👦");

  const dir = await mkdtemp(join(tmpdir(), "cc-vtt-cache-"));
  try {
    clearSubtitleCache();
    const vttPath = join(dir, "styled.vtt");
    await writeFile(vttPath, "WEBVTT\nSTYLE\n::cue { color: #00ff00; text-align: left; }\n\n00:00:00.000 --> 00:00:02.000\nStyled Line\n", "utf8");
    const vttComp = baseComp([
      { name: "s", kind: "subtitle", clips: [{ type: "subtitle", src: vttPath, start: 0, duration: 2 }] },
    ], 240, 120);
    await renderFrame(vttComp, 15, 0);
    assert.equal(isSubtitleCached(vttPath), true);
  } finally {
    clearSubtitleCache();
    await rm(dir, { recursive: true, force: true });
  }
});

test("poseSkeleton resolves child start at parent endpoint and drawSkeleton restores canvas state", () => {
  const skeleton = [
    { name: "upper", parent: null, length: 50, angle: 0 },
    { name: "lower", parent: "upper", length: 40, angle: 90 },
  ];
  const joints = poseSkeleton(skeleton, {}, { x: 10, y: 20 });
  assert.ok(Math.abs(joints["lower"]!.x - joints["upper:end"]!.x) < 1e-6);
  assert.ok(Math.abs(joints["lower"]!.y - joints["upper:end"]!.y) < 1e-6);

  const canvas = createCanvas(120, 120);
  const ctx = canvas.getContext("2d");
  ctx.translate(7, 9);
  drawSkeleton(ctx, skeleton, {}, { anchor: { x: 20, y: 20 } });
  const m = ctx.getTransform();
  assert.equal(m.e, 7);
  assert.equal(m.f, 9);
});

test("alpha MatteProps, path MaskProps (normal + inverted), and GroupClip effects composite cleanly", async () => {
  const comp = baseComp([
    {
      name: "bg",
      kind: "visual",
      clips: [{ type: "solid", color: "#0000ff", width: 100, height: 100, start: 0, duration: 1 }],
    },
    {
      name: "matte-src",
      kind: "visual",
      clips: [{
        type: "shape",
        name: "half-matte",
        shapeType: "rectangle",
        fill: "#ffffff",
        width: 50,
        height: 100,
        transform: { x: 0, y: 0 },
        start: 0,
        duration: 1,
      }],
    },
    {
      name: "matted-layer",
      kind: "visual",
      clips: [{
        type: "shape",
        shapeType: "rectangle",
        fill: "#ff0000",
        width: 100,
        height: 100,
        matte: { kind: "alpha", source: "half-matte" },
        start: 0,
        duration: 1,
      }],
    },
  ], 100, 100, 10, 1);

  const res = await renderFrame(comp, 0, 0);
  const left = pixelAt(res.canvas, 25, 50);
  const right = pixelAt(res.canvas, 75, 50);
  assert.ok(left[0] > 200 && left[1] < 30 && left[2] < 30, "matted red layer renders red on the half-matte side at (25,50)");
  assert.ok(right[2] > 200 && right[0] < 30, "matted red layer must not overwrite underlying blue on unmasked side");

  const groupedComp = baseComp([
    {
      name: "grp-track",
      kind: "visual",
      clips: [{
        type: "group",
        opacity: 0.5,
        children: [{
          type: "solid",
          color: "#ffffff",
          width: 80,
          height: 80,
          effects: [{ name: "brightness", params: { amount: -0.5 } }],
          start: 0,
          duration: 1,
        }],
        start: 0,
        duration: 1,
      }],
    },
  ], 80, 80, 10, 1);
  const grpRes = await renderFrame(groupedComp, 0, 0);
  const grpPx = pixelAt(grpRes.canvas, 40, 40);
  assert.ok(grpPx[0] > 10 && grpPx[0] < 200, "GroupClip applies child opacity and brightness effect");

  const pathMaskComp = baseComp([
    {
      name: "path-mask",
      kind: "visual",
      clips: [{
        type: "solid",
        color: "#22c55e",
        width: 80,
        height: 80,
        mask: {
          kind: "path",
          shape: {
            kind: "path",
            segments: [
              { command: "move", points: [{ x: 0, y: 0 }] },
              { command: "line", points: [{ x: 40, y: 0 }] },
              { command: "line", points: [{ x: 40, y: 80 }] },
              { command: "line", points: [{ x: 0, y: 80 }] },
              { command: "close", points: [] },
            ],
          },
          invert: true,
        },
        start: 0,
        duration: 1,
      }],
    },
  ], 80, 80, 10, 1);
  const maskedRes = await renderFrame(pathMaskComp, 0, 0);
  assert.ok(pixelAt(maskedRes.canvas, 20, 40)[1] < 20, "inverted path mask cuts left half");
  assert.ok(pixelAt(maskedRes.canvas, 60, 40)[1] > 180, "inverted path mask keeps right half");
});

test("wipe/iris softness feathering, dissolve invert=true, and MeshWarp dstPoints bbox/scaling work properly", () => {
  const from = createCanvas(80, 80);
  const fCtx = from.getContext("2d");
  fCtx.fillStyle = "#ff0000";
  fCtx.fillRect(0, 0, 80, 80);

  const to = createCanvas(80, 80);
  const tCtx = to.getContext("2d");
  tCtx.fillStyle = "#00ff00";
  tCtx.fillRect(0, 0, 80, 80);

  const outWipe = createCanvas(80, 80);
  wipe(outWipe.getContext("2d"), { progress: 0.5, from, to, width: 80, height: 80, seed: 0 }, "left", 24);
  const midPixel = pixelAt(outWipe, 38, 40);
  assert.ok(midPixel[0] > 10 && midPixel[1] > 10, `expected blended edge pixel in soft wipe, got ${midPixel.join(",")}`);

  const outIris = createCanvas(80, 80);
  iris(outIris.getContext("2d"), { progress: 0.5, from, to, width: 80, height: 80, seed: 0 }, 24);
  assert.ok(pixelAt(outIris, 40, 40)[1] > 200);

  const outDissolveEnd = createCanvas(80, 80);
  dissolveByImage(outDissolveEnd.getContext("2d"), { progress: 1, from, to, width: 80, height: 80, seed: 0 }, { invert: true, softness: 0.2 });
  assert.ok(pixelAt(outDissolveEnd, 40, 40)[1] > 230, "inverted dissolve at progress=1 must end on 100% `to`");

  const src = createCanvas(40, 40);
  const sCtx = src.getContext("2d");
  sCtx.fillStyle = "#ffffff";
  sCtx.fillRect(0, 0, 40, 40);
  const grid = applyWarpDisplacements(createWarpGrid(2, 2, 40, 40), [{ col: 1, row: 1, dx: 25, dy: 0 }]);
  const warped = applyWarp(src, grid, 80, 80);
  assert.equal(warped.width, 80);
});

test("Text3d uses vector glyph extrusion and Model3d decodes GLB PBR textures, loads OBJ, and rejects unsupported with CC2002", async () => {
  const comp3d = baseComp([
    {
      name: "t3d",
      kind: "visual",
      clips: [{
        type: "text3d",
        content: "Hi",
        fontSize: 48,
        fontFamily: "Cinecode Sans",
        extrusionDepth: 10,
        start: 0,
        duration: 1,
      }],
    },
  ], 160, 100, 10, 1);
  const session = createSession("model-3d");
  try {
    const rendered = await renderFrame(comp3d, 0, 0, { session });
    const d = rendered.canvas.getContext("2d").getImageData(0, 0, 160, 100).data;
    assert.ok(d.some((v: number, idx: number) => idx % 4 !== 3 && v > 20), "vector Text3d rendered pixels");
  } finally {
    session.dispose();
  }

  const dir = await mkdtemp(join(tmpdir(), "cc-model-"));
  try {
    const texData = new Uint8Array([0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255]);
    const scene = scene3d("textured");
    const matIdx = scene.addMaterial({
      name: "greenTex",
      baseColor: [1, 1, 1, 1],
      baseColorTexture: { width: 2, height: 2, data: texData },
    });
    const meshIdx = scene.addMesh("cube", box3d(1.5, 1.5, 1.5), matIdx);
    scene.addNode({ name: "node", meshIndex: meshIdx });
    const glbPath = join(dir, "textured.glb");
    await writeFile(glbPath, exportGlb(scene.build()));

    const renderer = new Model3dRenderer();
    await renderer.loadModel(glbPath);
    const loadedScene = renderer.getSceneDescriptor();
    assert.ok(loadedScene?.materials[0]?.baseColorTexture, "GLB baseColorTexture must be decoded into Scene3dTexture");
    const frameCanvas = await renderer.renderFrame(0, 30, { src: glbPath, width: 64, height: 64, backend: "software" });
    const center = pixelAt(frameCanvas, 32, 32);
    assert.ok(center[1] > center[0] + 30 && center[1] > center[2] + 30, "rendered GLB pixel should reflect green baseColorTexture");
    renderer.dispose();

    const objPath = join(dir, "tri.obj");
    await writeFile(objPath, "v 0 1 0\nv -1 -1 0\nv 1 -1 0\nf 1 2 3\n", "utf8");
    const objRenderer = new Model3dRenderer();
    await objRenderer.loadModel(objPath);
    assert.equal(objRenderer.getSceneDescriptor()?.meshes.length, 1);
    objRenderer.dispose();

    const badPath = join(dir, "bad.fbx");
    await writeFile(badPath, "not-a-model", "utf8");
    const badRenderer = new Model3dRenderer();
    await assert.rejects(
      () => badRenderer.loadModel(badPath),
      (err: Error & { code?: string }) => err.code === "CC2002",
    );
    badRenderer.dispose();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("shape drawPath handles 100,000 points without call stack overflow", () => {
  const canvas = createCanvas(100, 100);
  const ctx = canvas.getContext("2d");
  const drawContext: DrawContext = {
    canvas: canvas as unknown as DrawContext["canvas"],
    ctx: ctx as unknown as DrawContext["ctx"],
    transform: createDefaultTransform(),
    opacity: 1,
    blendMode: "source-over",
    clipPath: null,
  };
  const segments: PathSegment[] = [];
  for (let i = 0; i < 100_000; i++) {
    segments.push({ command: "line", points: [{ x: i % 100, y: (i * 3) % 100 }] });
  }
  assert.doesNotThrow(() => {
    drawPath(drawContext, segments, { fill: { r: 255, g: 0, b: 0, a: 1 } });
  });
});
