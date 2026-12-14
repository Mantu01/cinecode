import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createProjectResolver } from "../../../dist/esm/cli/resolve/project-resolver.js";
import { compileAir } from "../../../dist/esm/ir/compile.js";
import { loadUserModuleNamespace } from "../../../dist/esm/loader/index.js";
import { renderFrame } from "../../../dist/esm/renderer/engine.js";
import {
  audio,
  clip,
  column,
  compose,
  crossfade,
  dissolve,
  fade,
  fadeWhite,
  gradient,
  grid,
  group,
  image,
  iris,
  irisClose,
  irisOpen,
  parallel,
  push,
  row,
  scanMediaCatalog,
  scene,
  sequence,
  shape,
  slide,
  solid,
  spin,
  stack,
  subtitles,
  syncMediaTypes,
  text,
  toMediaIdentifier,
  track,
  validateAirMediaRefs,
  wipe,
  wipeCurve,
  wipeDiagonal,
  zoom,
} from "../../../dist/esm/authoring/index.js";

test("compose() and all builders produce frozen AIR nodes and compile cleanly", () => {
  const s = solid("#0f172a").for(3).opacity(0.9).id("bg");
  assert.equal(Object.isFrozen(s), true);
  assert.equal(Object.isFrozen(s.node), true);

  const doc = compose(
    { name: "builder-smoke", size: "720p", fps: 30, background: "#000000" },
    [
      track("v", [
        sequence([
          s,
          crossfade(0.5),
          text("Hi", { fontSize: 48 }).for(2).position(100, 200).anchor("center").scale(1.1).rotation(5),
        ]),
        parallel([
          shape("ellipse", { width: 50, height: 50, fill: "#fff" }).at(0).for(1),
          gradient("#123456").at(0).for(1),
        ]).at(5),
        row([text("a"), text("b")], { gap: 10 }).at(6).for(1),
        column([text("c")], { gap: 5 }).at(7).for(1),
        stack([solid("#111")]).at(8).for(1),
        grid([solid("#222")], { columns: 2 }).at(9).for(1),
        group([solid("#333")]).at(10).for(1),
        scene([solid("#444")]).at(11).for(1),
      ]),
    ],
  );

  assert.equal(doc.ir, "1");
  const comp = compileAir(doc);
  assert.equal(comp.width, 1280);
  assert.equal(comp.height, 720);

  // Verify all transition builders construct valid transition nodes
  const transitions = [
    crossfade(0.5), wipe(0.5), push(0.5), slide(0.5), dissolve(0.5),
    fade(0.5), fadeWhite(0.5), iris(0.5), irisOpen(0.5), irisClose(0.5),
    zoom(0.5), spin(0.5), wipeDiagonal(0.5), wipeCurve(0.5),
  ];
  assert.equal(transitions.length, 14);
  for (const t of transitions) {
    assert.equal(t.node.type, "transition");
  }

  // Verify media & audio builders accept MediaRef and chain methods
  const ref = { kind: "audio" as const, path: "theme.mp3", name: "theme" };
  const a = audio(ref).for(4).offset(0.5).trim(3).fade(0.05).volume(0.8).duck("speech", { by: 10 });
  assert.equal(a.node.type, "audio");
  assert.equal(clip("v.mp4").node.type, "video");
  assert.equal(image("p.png").node.type, "image");
  assert.equal(subtitles("hello").node.type, "subtitle");
});

test("Unknown option keys throw coded error CC1014", () => {
  assert.throws(() => compose({ badOpt: true } as never, []), (e: { code?: string }) => e.code === "CC1014");
  assert.throws(() => solid("#000", { badKey: 1 } as never), (e: { code?: string }) => e.code === "CC1014");
  assert.throws(() => text("hi", { nope: 2 } as never), (e: { code?: string }) => e.code === "CC1014");
  assert.throws(() => track("t", [], { bad: 1 } as never), (e: { code?: string }) => e.code === "CC1014");
  assert.throws(() => solid("#000").enter({ preset: "slide" } as never), (e: { code?: string }) => e.code === "CC1014");
  assert.throws(() => audio("a.mp3").duck("s", { bad: 1 } as never), (e: { code?: string }) => e.code === "CC1014");
});

test("Typed media: identifier rules, collision errors, .d.ts sync, and cinecode:media hook", async () => {
  assert.equal(toMediaIdentifier("hero.jpg"), "hero");
  assert.equal(toMediaIdentifier("theme-music.mp3"), "themeMusic");
  assert.equal(toMediaIdentifier("01_intro.mp4"), "_01Intro");

  const dir = mkdtempSync(join(tmpdir(), "cinecode-authoring-"));
  try {
    const mediaDir = join(dir, "media");
    const cacheDir = join(dir, ".cinecode", "cache");
    mkdirSync(join(mediaDir, "bg"), { recursive: true });
    writeFileSync(join(mediaDir, "hero.png"), "fake-png");
    writeFileSync(join(mediaDir, "bg", "theme-music.mp3"), "fake-mp3");

    const { dtsPath } = syncMediaTypes(mediaDir, cacheDir);
    assert.equal(existsSync(dtsPath), true);
    const dts = readFileSync(dtsPath, "utf8");
    assert.match(dts, /declare module "cinecode:media"/);
    assert.match(dts, /readonly hero: MediaRef/);
    assert.match(dts, /readonly themeMusic: MediaRef/);

    // Virtual module import from a real .ts user file
    writeFileSync(
      join(dir, "main.ts"),
      [
        'import media from "cinecode:media";',
        "export default {",
        '  ir: "1",',
        '  name: "virtual-media-test",',
        '  size: "720p",',
        "  fps: 30,",
        "  tracks: [{ id: 'main', clips: [{ type: 'image', src: media.hero.path, for: 2 }] }],",
        "};",
        "",
      ].join("\n"),
    );

    const ns = await loadUserModuleNamespace<{ default: { tracks: { clips: { src: string }[] }[] } }>(
      join(dir, "main.ts"),
      dir,
      { fresh: true },
    );
    assert.equal(ns.default.tracks[0]!.clips[0]!.src, join(mediaDir, "hero.png"));

    // Missing string media ref throws CC2001
    const missingDoc = compose({ name: "missing-media" }, [image("does-not-exist.png")]);
    assert.throws(() => validateAirMediaRefs(missingDoc, mediaDir, dir), (e: { code?: string }) => e.code === "CC2001");

    // Collision throws CC1305
    writeFileSync(join(mediaDir, "hero.jpg"), "fake-jpg");
    assert.throws(() => scanMediaCatalog(mediaDir), (e: { code?: string }) => e.code === "CC1305");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Project discovery works with main.ts only (no cinecode.config.ts)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-no-config-"));
  try {
    mkdirSync(join(dir, "media"), { recursive: true });
    writeFileSync(
      join(dir, "main.ts"),
      [
        "export default {",
        '  ir: "1",',
        '  name: "configless",',
        '  size: "720p",',
        "  fps: 30,",
        "  tracks: [{ id: 'main', clips: [{ type: 'solid', color: '#0f172a', for: 2 }] }],",
        "};",
        "",
      ].join("\n"),
    );

    const resolver = createProjectResolver({ root: dir });
    const res = await resolver.resolve();
    assert.equal(res.mode, "project");
    assert.equal(res.compositions.length, 1);
    assert.equal(res.compositions[0]!.name, "configless");
    assert.equal(existsSync(join(dir, ".cinecode", "types", "media.d.ts")), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Level 1, 2, and 3 examples load, compile, and render frames", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-levels-"));
  try {
    writeFileSync(
      join(dir, "level1.ts"),
      [
        "export default {",
        '  ir: "1",',
        '  name: "level1-example",',
        '  size: "1080p",',
        "  fps: 30,",
        "  tracks: [{ id: 'main', clips: [{ type: 'solid', color: '#0f172a', for: 2 }] }],",
        "};",
      ].join("\n"),
    );
    writeFileSync(
      join(dir, "level2.ts"),
      [
        "export default {",
        '  ir: "1",',
        '  name: "level2-example",',
        '  size: "1080p",',
        "  fps: 30,",
        "  tracks: [{ id: 'bg', clips: [{ type: 'solid', color: '#1e293b', for: 2 }] }, { id: 'fg', clips: [{ type: 'text', text: 'Level 2', fontSize: 48, for: 2 }] }],",
        "};",
      ].join("\n"),
    );
    writeFileSync(
      join(dir, "level3.ts"),
      [
        "export default {",
        '  ir: "1",',
        '  name: "level3-example",',
        '  size: "1080p",',
        "  fps: 30,",
        "  tracks: [{ id: 'main', clips: [{ type: 'shape', shape: 'ellipse', width: '25vw', height: '25vh', fill: '#38bdf8', for: 2 }] }],",
        "};",
      ].join("\n"),
    );
    for (const name of ["level1.ts", "level2.ts", "level3.ts"]) {
      const file = join(dir, name);
      const ns = await loadUserModuleNamespace<{ default: Parameters<typeof compileAir>[0] }>(file, dir, { fresh: true });
      const comp = compileAir(ns.default);
      const frame = await renderFrame(comp, 0, 0.5);
      assert.equal(frame.canvas.width, 1920);
      assert.equal(frame.canvas.height, 1080);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
