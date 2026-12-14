import test from "node:test";
import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../../../..");
const distEsmDir = resolve(repoRoot, "packages/cinecode/dist/esm");

const cinecode = await import(pathToFileURL(resolve(distEsmDir, "index.js")).href);
const { compileAir } = await import(pathToFileURL(resolve(distEsmDir, "ir/index.js")).href);
const { createRenderSession, renderFrame } = await import(pathToFileURL(resolve(distEsmDir, "renderer/engine.js")).href);
const { resolveFrameCamera2D } = await import(pathToFileURL(resolve(distEsmDir, "renderer/camera-2d.js")).href);
const { createConversion } = await import(pathToFileURL(resolve(distEsmDir, "core/time/convert.js")).href);

const {
  compose,
  solid,
  shape,
  track,
  group,
  cel,
  camera2d,
  model3d,
  bone,
  rig,
  lipSync,
  autoBlink,
  inkStroke,
  celShade,
  smearFrame,
  impactFrame,
  drive,
  cycle,
  pingPong,
  oscillate,
  springTo,
  createSpringChain,
  evaluatePendulumChain,
  squashStretch,
  poseSkeletonTransforms,
  solveTwoBoneIK,
  solveFabrikIK,
  interpolatePose,
  variableWidthPath,
} = cinecode;

test("7.1 loops, procedural motion, spring pendulum determinism, squashStretch and drive() keyframes", () => {
  assert.equal(cycle(2.5, 2), 0.5);
  assert.equal(pingPong(1.5, 1), 0.5);
  assert.ok(Math.abs(oscillate(0, 10, 1, 0.25) - 10) < 1e-6);
  assert.ok(springTo(0, 100, 10) > 99);

  const sq = squashStretch(100, { intensity: 0.002, maxStretch: 1.4 });
  assert.ok(Math.abs(sq.scaleX * sq.scaleY - 1) < 1e-3);

  const chain = createSpringChain(3, { linkLength: 20, stiffness: 0.95 });
  const anchorAtTime = (t: number) => ({ x: 100 + Math.sin(t * 6) * 40, y: 50 });
  const passA = evaluatePendulumChain({ anchorAtTime, time: 0.75, links: chain });
  const passB = evaluatePendulumChain({ anchorAtTime, time: 0.75, links: chain });
  assert.deepEqual(passA, passB);
  assert.equal(passA.length, 4);
  for (let i = 0; i < 3; i += 1) {
    const dist = Math.hypot(passA[i + 1]!.x - passA[i]!.x, passA[i + 1]!.y - passA[i]!.y);
    assert.ok(Math.abs(dist - 20) < 3, `link ${i} stretched too far: ${dist}`);
  }

  const driven = drive("rotation", (t: number) => oscillate(-10, 10, 1, t), { to: 1, fps: 10 });
  assert.ok(Array.isArray(driven.rotation) && driven.rotation.length >= 10);
});

test("7.2 Two-bone IK, FABRIK IK, pose interpolation, and cyclic bone CC3007 error", () => {
  const ikReachable = solveTwoBoneIK({ x: 0, y: 0 }, 50, 40, { x: 60, y: 30 }, 1);
  assert.equal(ikReachable.reached, true);
  assert.ok(Math.hypot(ikReachable.end.x - 60, ikReachable.end.y - 30) < 0.05);

  const ikFlipped = solveTwoBoneIK({ x: 0, y: 0 }, 50, 40, { x: 60, y: 30 }, -1);
  assert.notEqual(Math.sign(ikReachable.elbow.y), Math.sign(ikFlipped.elbow.y));

  // Unreachable far target clamps cleanly with finite coordinates (no NaN)
  const ikFar = solveTwoBoneIK({ x: 0, y: 0 }, 50, 40, { x: 500, y: 0 }, 1);
  assert.equal(ikFar.reached, false);
  assert.equal(Number.isFinite(ikFar.end.x) && Number.isFinite(ikFar.end.y), true);
  assert.ok(Math.abs(ikFar.end.x - 90) < 0.2);

  // FABRIK 4-bone chain reaches interior point < 0.5px
  const fabrik = solveFabrikIK(
    [
      { x: 0, y: 0, length: 30 },
      { x: 30, y: 0, length: 30 },
      { x: 60, y: 0, length: 25 },
      { x: 85, y: 0, length: 20 },
    ],
    { x: 45, y: 50 },
    16,
    0.1,
  );
  assert.equal(fabrik.reached, true);
  assert.ok(Math.hypot(fabrik.end.x - 45, fabrik.end.y - 50) < 0.5);

  // Shortest-arc pose interpolation wraps cleanly across PI/-PI seam
  const blended = interpolatePose({ head: Math.PI - 0.1 }, { head: -Math.PI + 0.1 }, 0.5);
  assert.ok(Math.abs(Math.abs(blended.head!) - Math.PI) < 0.05);

  // Cyclic bone parent chain throws CC3007 with actionable fixHint
  assert.throws(
    () =>
      poseSkeletonTransforms([
        { name: "a", parent: "b", length: 20, angle: 0 },
        { name: "b", parent: "a", length: 20, angle: 0 },
      ]),
    (err: { code?: string; fixHint?: string }) => err.code === "CC3007" && typeof err.fixHint === "string",
  );
});

test("7.2 & 7.3 rig(), attachBone + zIndex ordering, lipSync(), autoBlink(), and validation errors", async () => {
  // Missing visemes rejects cleanly with CC3007
  assert.throws(
    () => lipSync({ script: "hello", visemes: {} }),
    (err: { code?: string }) => err.code === "CC3007",
  );

  // Synthesize PCM buffer: silence [0..0.3s], voiced [0.3..1.0s]
  const sampleRate = 8000;
  const durationSec = 1.0;
  const pcm = new Float32Array(sampleRate * durationSec);
  for (let i = Math.floor(sampleRate * 0.3); i < pcm.length; i += 1) {
    pcm[i] = Math.sin((i / sampleRate) * Math.PI * 2 * 220) * 0.6;
  }

  const mouth = lipSync({
    script: "hello world",
    audioSamples: pcm,
    sampleRate,
    fps: 30,
    duration: durationSec,
    threshold: 0.05,
    minDwellFrames: 2,
    visemes: {
      rest: shape("rectangle", { width: 20, height: 4, fill: "#ef4444" }),
      A: shape("ellipse", { width: 24, height: 18, fill: "#ef4444" }),
      O: shape("ellipse", { width: 16, height: 16, fill: "#f97316" }),
    },
  });
  const mouthNode = mouth.node as { cues?: Array<{ atFrame: number }> };
  assert.ok(Array.isArray(mouthNode.cues) && mouthNode.cues.length >= 2);
  assert.equal(mouthNode.cues[0]!.atFrame, 0);

  const blink = autoBlink({
    open: shape("ellipse", { width: 12, height: 10, fill: "#ffffff" }),
    closed: shape("rectangle", { width: 12, height: 2, fill: "#111827" }),
    interval: 0.4,
    totalDuration: 1.0,
    fps: 30,
    seed: 9,
  });
  assert.ok(((blink.node as { cues?: unknown[] }).cues?.length ?? 0) >= 3);

  // Rig with bone-attached back arm (zIndex -1) and front arm (zIndex 5) + IK pre-solve
  const heroRig = rig({
    id: "hero",
    position: { x: 80, y: 80 },
    duration: 1.0,
    bones: [
      bone("torso", { parent: null, length: 40, angle: -Math.PI / 2, zIndex: 1 }),
      bone("backArm", {
        parent: "torso",
        length: 30,
        angle: 0,
        zIndex: -1,
        parts: [shape("rectangle", { id: "back-rect", width: 24, height: 24, position: { x: 0, y: -12 }, fill: "#22c55e" })],
      }),
      bone("frontArm", {
        parent: "torso",
        length: 30,
        angle: 0,
        zIndex: 5,
        parts: [shape("rectangle", { id: "front-rect", width: 24, height: 24, position: { x: 0, y: -12 }, fill: "#ef4444" })],
      }),
    ],
    parts: [
      mouth.for(1.0),
      blink.for(1.0),
    ],
  });

  const comp = compileAir(compose({ name: "AnimeRig", size: [160, 160], fps: 30, duration: 1 }, [heroRig]));
  const session = createRenderSession();
  try {
    const res = await renderFrame(comp, 0, 0, { session });
    assert.equal(res.canvas.width, 160);
    // Front arm zIndex 5 (red #ef4444) paints over back arm zIndex -1 (green #22c55e) at overlap x=80, y=28
    const px = res.canvas.getContext("2d").getImageData(80, 28, 1, 1).data;
    assert.ok(px[0]! > 180 && px[1]! < 100, `Expected front red arm on top, got rgba(${px.join(",")})`);
  } finally {
    session.dispose();
  }
});

test("7.4 partial static-part caching, tapered inkStroke, and celShade", async () => {
  const ink = variableWidthPath(
    [{ x: 10, y: 10 }, { x: 50, y: 20 }, { x: 90, y: 10 }],
    { width: 12, taperStart: 0.3, taperEnd: 0.3 },
  );
  assert.ok(ink.d.startsWith("M ") && ink.d.endsWith(" Z"));
  assert.equal(ink.points.length, 6);

  const comp = compileAir(compose({ name: "PlateCache", size: [160, 120], fps: 30, duration: 1 }, [
    group([
      shape("rectangle", { id: "static-body", width: 80, height: 60, position: { x: 20, y: 20 }, fill: "#38bdf8", staticCache: true }).for(1),
      cel({
        id: "anim-mouth",
        frames: [
          shape("rectangle", { width: 10, height: 10, position: { x: 100, y: 40 }, fill: "#ffffff" }),
          shape("rectangle", { width: 18, height: 10, position: { x: 100, y: 40 }, fill: "#f59e0b" }),
        ],
        playMode: "loop",
      }).for(1),
      inkStroke([{ x: 10, y: 100 }, { x: 80, y: 95 }, { x: 140, y: 105 }], { width: 8, taperEnd: 0.4, fill: "#111827" }).for(1),
      celShade(shape("ellipse", { width: 30, height: 30, position: { x: 110, y: 70 }, fill: "#f43f5e" })).for(1),
      smearFrame(shape("rectangle", { width: 16, height: 12, position: { x: 40, y: 80 }, fill: "#eab308" })).for(0.2),
      impactFrame({ width: 160, height: 120 }).at(0.5),
    ], { duration: 1 }),
  ]));

  const session = createRenderSession();
  try {
    await renderFrame(comp, 0, 0, { session });
    const sizeAfterFrame0 = session.staticLayerCache.size;
    assert.ok(sizeAfterFrame0 >= 1, "expected static-body part plate to populate staticLayerCache");
    let partKey = "";
    for (const k of session.staticLayerCache.keys()) {
      if (k.startsWith("part:")) partKey = k;
    }
    assert.ok(partKey.length > 0, `expected part:* key in staticLayerCache; keys=${[...session.staticLayerCache.keys()].join(",")}`);
    const firstCanvasRef = session.staticLayerCache.get(partKey)!.canvas;
    for (let f = 1; f < 5; f += 1) {
      await renderFrame(comp, f, 0, { session });
    }
    assert.equal(session.staticLayerCache.get(partKey)!.canvas, firstCanvasRef, "static part plate canvas should be reused across frames");
  } finally {
    session.dispose();
  }
});

test("7.5 model3d preserves scene3d + backend across compileAir and camera2d follow + dof resolve deterministically", async () => {
  const sceneDescriptor = {
    nodes: [{ name: "Box", meshIndex: 0 }],
    rootNodes: [0],
    cameras: [],
    lights: [],
    materials: [],
    meshes: [{
      name: "Cube",
      positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
      normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
      uvs: [0, 0, 1, 0, 0, 1],
      indices: [0, 1, 2],
    }],
  };
  const air = compose({ name: "Follow3D", size: [320, 180], fps: 30, duration: 2 }, [
    track("bg", [
      solid("#0f172a").for(2),
    ], { depth: 3 }),
    track("hero-track", [
      shape("rectangle", {
        id: "hero",
        width: 30,
        height: 30,
        fill: "#ffffff",
        keyframes: { x: [{ at: 0, value: 160 }, { at: 1, value: 260 }] },
      }).for(2),
    ]),
    track("m3d", [
      model3d(sceneDescriptor, { backend: "software", width: 120, height: 120 }).for(2),
    ]),
    track("cam", [
      camera2d({
        follow: "hero",
        followDamping: 0.4,
        dof: { focusDepth: 0, aperture: 3, maxBlur: 8 },
      }).for(2),
    ]),
  ]);

  const comp = compileAir(air);
  const allClips = comp.rootTimeline.tracks.flatMap((tr: { readonly clips: readonly { readonly type: string }[] }) => tr.clips);
  const modelClip = allClips.find((c: { readonly type: string }) => c.type === "model3d") as { scene3d?: unknown; backend?: string } | undefined;
  assert.ok(modelClip, "expected lowered model3d clip");
  assert.deepEqual(modelClip.scene3d, sceneDescriptor);
  assert.equal(modelClip.backend, "software");

  const conversion = createConversion(30);
  const cam0 = resolveFrameCamera2D(comp, 0, 0, conversion);
  const cam15 = resolveFrameCamera2D(comp, 15, 0, conversion);
  const cam30 = resolveFrameCamera2D(comp, 30, 0, conversion);
  assert.ok(cam0 && cam15 && cam30);
  assert.equal(cam30.dof?.focusDepth, 0);
  assert.ok(cam30.x > cam15.x && cam15.x > cam0.x, `expected damped camera follow x progression: ${cam0.x} < ${cam15.x} < ${cam30.x}`);

  // Render full frame exercising DOF track blur cleanly without throwing
  const session = createRenderSession();
  try {
    const rendered = await renderFrame(comp, 15, 0, { session });
    assert.equal(rendered.canvas.width, 320);
  } finally {
    session.dispose();
  }
});
