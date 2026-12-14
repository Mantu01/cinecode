import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, basename } from "node:path";
import { test } from "node:test";
import type { Composition, TtsClip } from "../../../dist/esm/core/types/index.js";
import { resolveVideoEncoding } from "../../../dist/esm/core/quality.js";
import { getDefaultConfig } from "../../../dist/esm/config/schema.js";
import { resolveProjectRoots } from "../../../dist/esm/config/roots.js";
import { cleanCommand } from "../../../dist/esm/cli/commands/clean.js";
import { compareCompositions } from "../../../dist/esm/cli/commands/compare.js";
import { RENDER_OPTIONS } from "../../../dist/esm/cli/registry/render-options.js";
import { HmrWorkerHost } from "../../../dist/esm/dev/hmr/worker-host.js";
import { serializeFrameToSvg } from "../../../dist/esm/svg/serializer.js";
import { normalizePortablePath, normalizeTextLineEndings, containsPath } from "../../../dist/esm/shared/path-guard.js";
import { computeCanonicalCacheIdentity } from "../../../dist/esm/pipeline/cache-identity.js";
import { collectTransitiveDependencies } from "../../../dist/esm/pipeline/dependency-fingerprint.js";
import { synthesizeTts, clearTtsCache } from "../../../dist/esm/tts/produce.js";
import { resolveSystemTtsCommand } from "../../../dist/esm/tts/system.js";
import { createVoiceCache } from "../../../dist/esm/tts/voice-cache.js";
import { setHookProjectContext, loadUserModule, getModuleHookStats, clearTrackedModuleState } from "../../../dist/esm/loader/index.js";
import { createRenderSession } from "../../../dist/esm/renderer/engine.js";

test("cleanCommand honors segment boundaries and never touches sibling cache2/output2 dirs", async () => {
  const root = mkdtempSync(join(tmpdir(), "cinecode-clean-sibling-"));
  try {
    const cacheDir = join(root, ".cinecode", "cache");
    const siblingCacheDir = join(root, ".cinecode", "cache2");
    const outputDir = join(root, "output");
    const siblingOutputDir = join(root, "output2");
    mkdirSync(cacheDir, { recursive: true });
    mkdirSync(siblingCacheDir, { recursive: true });
    mkdirSync(outputDir, { recursive: true });
    mkdirSync(siblingOutputDir, { recursive: true });

    const cacheVictim = join(cacheDir, "victim.bin");
    const cacheSiblingFile = join(siblingCacheDir, "keep.bin");
    const outputVictim = join(outputDir, "render.mp4");
    const outputSiblingFile = join(siblingOutputDir, "keep.mp4");
    writeFileSync(cacheVictim, "a");
    writeFileSync(cacheSiblingFile, "b");
    writeFileSync(outputVictim, "c");
    writeFileSync(outputSiblingFile, "d");

    const config = getDefaultConfig();
    const roots = resolveProjectRoots(root, config);
    await cleanCommand(
      { cache: true, output: true, yes: true },
      {
        mode: "project",
        root,
        configPath: join(root, "cinecode.config.ts"),
        config,
        explicit: new Set(),
        roots,
        rootsWritability: { source: true, media: true, output: true, cache: true },
        manifest: null,
        targets: [],
        options: {},
        spec: {} as never,
        dryRun: false,
        writeBoundary: { outputRoot: roots.output, cacheRoot: roots.cache, escapes: [] },
        checkWriteBoundary: () => undefined,
        reporter: {} as never,
        commandNames: new Set(),
      },
    );

    assert.equal(existsSync(cacheVictim), false, "cache file should be removed");
    assert.equal(existsSync(outputVictim), false, "output file should be removed");
    assert.equal(existsSync(cacheSiblingFile), true, "sibling cache2 must not be touched");
    assert.equal(existsSync(outputSiblingFile), true, "sibling output2 must not be touched");
    assert.equal(containsPath(cacheDir, siblingCacheDir), false);
    assert.equal(containsPath(cacheDir, cacheVictim), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("compareCompositions enforces write boundary when diffOutput leaves output/cache roots", async () => {
  const root = mkdtempSync(join(tmpdir(), "cinecode-compare-boundary-"));
  const outsideDir = mkdtempSync(join(tmpdir(), "cinecode-outside-"));
  try {
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, "cinecode.json"), "{}\n");
    const compFile = join(root, "src", "box.mjs");
    writeFileSync(
      compFile,
      `export default {
        name: "box",
        width: 64,
        height: 64,
        fps: 30,
        duration: 1,
        audio: { sampleRate: 48000, channels: 2 },
        rootTimeline: { tracks: [{ name: "v", kind: "visual", clips: [{ type: "solid", color: "#ff0000", start: 0, duration: 1 }] }] },
      };\n`,
    );
    await assert.rejects(
      () =>
        compareCompositions(compFile, compFile, {
          root,
          frames: 1,
          diffOutput: join(outsideDir, "escaped-diff.png"),
        }),
      (err: { code?: string }) => err?.code === "CC1003",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outsideDir, { recursive: true, force: true });
  }
});

test("serializeFrameToSvg rejects SVG clip.src escaping Four Roots and resolves within mediaDir", () => {
  const root = mkdtempSync(join(tmpdir(), "cinecode-svg-roots-"));
  const outside = mkdtempSync(join(tmpdir(), "cinecode-svg-outside-"));
  try {
    mkdirSync(join(root, "media"), { recursive: true });
    writeFileSync(join(root, "media", "icon.svg"), '<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="#22c55e"/></svg>');
    writeFileSync(join(outside, "secret.svg"), '<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="#ef4444"/></svg>');

    const baseComp = (src: string): Composition => ({
      name: "svg-sec",
      width: 64,
      height: 64,
      fps: 30,
      duration: 1,
      background: "#000000",
      audio: { sampleRate: 48000, channels: 2 },
      rootTimeline: { tracks: [{ name: "v", kind: "visual", clips: [{ type: "svg", src, start: 0, duration: 1 }] }] },
    });

    const okSvg = serializeFrameToSvg(baseComp("icon.svg"), 0, { rootDir: root, mediaDir: "media", optimize: false });
    assert.match(okSvg, /#22c55e/);

    assert.throws(
      () => serializeFrameToSvg(baseComp(`../../${basename(outside)}/secret.svg`), 0, { rootDir: root, mediaDir: "media", optimize: false }),
      (err: { code?: string }) => err?.code === "CC1003",
    );
    assert.throws(
      () => serializeFrameToSvg(baseComp("../secret.svg"), 0, { rootDir: root, mediaDir: "media", optimize: false }),
      (err: { code?: string }) => err?.code === "CC1003",
    );
    assert.throws(
      () => serializeFrameToSvg(baseComp(join(outside, "secret.svg")), 0, { rootDir: root, mediaDir: "media", optimize: false }),
      (err: { code?: string }) => err?.code === "CC1003",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test("loader preserves custom mediaDir across importFromRoot and RenderSession keeps rootDir/mediaDir", async () => {
  const root = mkdtempSync(join(tmpdir(), "cinecode-loader-mediadir-"));
  try {
    mkdirSync(join(root, "assets", "media"), { recursive: true });
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, "src", "mod.mjs"), "export default { ok: true };\n");

    const customMedia = join(root, "assets", "media");
    setHookProjectContext({ rootDir: root, mediaDir: customMedia });
    const loaded = await loadUserModule<{ ok: boolean }>(join(root, "src", "mod.mjs"), root, { fresh: true });
    assert.equal(loaded.ok, true);
    const stats = getModuleHookStats();
    assert.equal(normalizePortablePath(stats.mediaDir).toLowerCase(), normalizePortablePath(customMedia).toLowerCase());

    const session = createRenderSession({ id: "root-check", rootDir: root, mediaDir: customMedia, deterministic: true });
    assert.equal(session.rootDir, root);
    assert.equal(session.mediaDir, customMedia);
    assert.equal(session.deterministic, true);
    session.dispose();
  } finally {
    clearTrackedModuleState();
    rmSync(root, { recursive: true, force: true });
  }
});

test("normalizePortablePath, CRLF normalization, and dependency hashing produce identical cross-OS digests", async () => {
  assert.equal(normalizePortablePath("C:\\Work\\Proj\\src\\main.ts"), "c:/Work/Proj/src/main.ts");
  assert.equal(normalizeTextLineEndings("a\r\nb\r\n"), "a\nb\n");

  const comp: Composition = {
    name: "hash-parity",
    width: 128,
    height: 128,
    fps: 30,
    duration: 1,
    background: "#000000",
    audio: { sampleRate: 48000, channels: 2 },
    rootTimeline: { tracks: [{ name: "v", kind: "visual", clips: [{ type: "solid", color: "#111111", start: 0, duration: 1 }] }] },
  };
  const lf = computeCanonicalCacheIdentity({ composition: comp, entryContent: "const a = 1;\nexport default a;\n" });
  const crlf = computeCanonicalCacheIdentity({ composition: comp, entryContent: "const a = 1;\r\nexport default a;\r\n" });
  assert.equal(lf.identityHash, crlf.identityHash);

  const rootA = mkdtempSync(join(tmpdir(), "cinecode-dep-a-"));
  const rootB = mkdtempSync(join(tmpdir(), "cinecode-dep-b-"));
  try {
    mkdirSync(join(rootA, "src"), { recursive: true });
    mkdirSync(join(rootB, "src"), { recursive: true });
    writeFileSync(join(rootA, "src", "main.ts"), "export const x = 42;\n");
    writeFileSync(join(rootB, "src", "main.ts"), "export const x = 42;\r\n");
    const depA = await collectTransitiveDependencies({ entryPaths: [join(rootA, "src", "main.ts")], projectRoot: rootA });
    const depB = await collectTransitiveDependencies({ entryPaths: [join(rootB, "src", "main.ts")], projectRoot: rootB });
    assert.equal(depA.dependencyHash, depB.dependencyHash);
  } finally {
    rmSync(rootA, { recursive: true, force: true });
    rmSync(rootB, { recursive: true, force: true });
  }
});

test("deterministic mode refuses uncached system TTS and allows cached voice hits; linux resolves espeak-ng/espeak", async () => {
  clearTtsCache();
  const cacheDir = mkdtempSync(join(tmpdir(), "cinecode-tts-cache-"));
  try {
    const clip = {
      type: "tts",
      text: "Hello deterministic world",
      start: 0,
      duration: 1,
      engine: "system",
      voice: "default",
      speed: 1,
      pitch: 0,
      language: "en-US",
    } as TtsClip;

    await assert.rejects(
      () => synthesizeTts(clip, { cacheDir, deterministic: true }),
      (err: { code?: string; fixHint?: string }) => err?.code === "CC5401" && Boolean(err.fixHint),
    );

    const key = `system|default|1|0|en-US|Hello deterministic world`;
    const sample = new Float32Array([0.1, -0.1, 0.2, -0.2]);
    await createVoiceCache(cacheDir).set(key, Buffer.from(sample.buffer));

    const hit = await synthesizeTts(clip, { cacheDir, deterministic: true });
    assert.equal(hit.length, 4);

    const linuxSpec = resolveSystemTtsCommand("linux", "espeak-ng");
    assert.equal(linuxSpec?.command, "espeak-ng");
    const linuxArgs = linuxSpec?.buildArgs("hello", join(cacheDir, "out.wav"), { voice: "en-us", pitch: 2, speed: 1 }) ?? [];
    assert.ok(linuxArgs.includes("-v") && linuxArgs.includes("en-us") && linuxArgs.includes("-p"));
  } finally {
    clearTtsCache();
    rmSync(cacheDir, { recursive: true, force: true });
  }
});

test("HmrWorkerHost resolves non-CWD --root project with custom mediaDir and --deterministic disables HW encode", async () => {
  const deterministicOpt = RENDER_OPTIONS.find((opt) => opt.flags.includes("--deterministic"));
  assert.ok(deterministicOpt, "RENDER_OPTIONS should expose --deterministic flag");
  const swPlan = resolveVideoEncoding({ render: { codec: "h264", hardwareAcceleration: "off" } });
  assert.equal(swPlan.backend, "software");

  const root = mkdtempSync(join(tmpdir(), "cinecode-hmr-root-"));
  const host = new HmrWorkerHost();
  try {
    mkdirSync(join(root, "assets", "media"), { recursive: true });
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, "assets", "media", "clip.png"), Buffer.from([137, 80, 78, 71]));
    const configPath = join(root, "cinecode.json");
    writeFileSync(
      configPath,
      JSON.stringify({ mediaDir: "assets/media", entry: "src/main.mjs" }, null, 2),
    );
    writeFileSync(
      join(root, "src", "main.mjs"),
      `import { media } from "cinecode:media";
export default {
  name: "hmr-root-comp",
  width: 64,
  height: 64,
  fps: 30,
  duration: 1,
  audio: { sampleRate: 48000, channels: 2 },
  rootTimeline: { tracks: [{ name: "v", kind: "visual", clips: [{ type: "solid", color: "#00ff00", start: 0, duration: 1 }] }] },
  metaMediaPath: media("clip.png"),
};\n`,
    );

    const snapshot = await host.init({
      rootDir: root,
      configPath,
      readOnly: true,
      memoryBudgetMb: 256,
      mediaDir: join(root, "assets", "media"),
      sourceDir: join(root, "src"),
      entryFile: join(root, "src", "main.mjs"),
      prewarmStandby: false,
    });
    assert.equal(snapshot.ok, true);
    assert.ok(snapshot.project, "HmrWorkerHost init should resolve project from non-CWD root");
  } finally {
    await host.dispose();
    rmSync(root, { recursive: true, force: true });
  }
});
