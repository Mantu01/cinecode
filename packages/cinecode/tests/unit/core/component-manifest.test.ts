import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  compose,
  component,
  componentSet,
  motionSet,
  defineCharacter,
  defineComponent,
  defineMotion,
  solid,
  text,
} from "../../../dist/esm/index.js";
import { expandComponentClip } from "../../../dist/esm/core/define/component-expand.js";
import { createProjectResolver } from "../../../dist/esm/project/resolver.js";
import { runCli } from "../../../dist/esm/cli/program.js";
import { ErrorCode } from "../../../dist/esm/errors/index.js";
import { compileAir } from "../../../dist/esm/ir/compile.js";
import { ModuleGraph } from "../../../dist/esm/dev/module-graph.js";
import { buildWelcomePayload } from "../../../dist/esm/dev/hmr/session-sync.js";
import { normalizeConfig } from "../../../dist/esm/config/schema.js";
import { validateManifestDocument } from "../../../dist/esm/manifest/validation.js";
import { referenceWarnings } from "../../../dist/esm/manifest/references.js";
import type { AudioClip, GroupClip } from "../../../dist/esm/core/types/index.js";

test("scoped ComponentRegistry prevents cross-project collisions and avoids global side effects", () => {
  const regA = componentSet();
  const regB = componentSet();

  defineComponent(
    "HeroBadge",
    () => ({ tracks: [{ name: "v", clips: [{ type: "solid", color: "#ff0000", start: 0, duration: 2 }] }] }),
    { registry: regA, timeScale: 2 },
  );
  defineComponent(
    "HeroBadge",
    () => ({ tracks: [{ name: "v", clips: [{ type: "solid", color: "#00ff00", start: 0, duration: 2 }] }] }),
    { registry: regB, holdFrames: 3 },
  );

  // Without an explicit registry, process-global state does not leak either definition.
  assert.equal(expandComponentClip({ type: "component", ref: "HeroBadge", start: 0, duration: 2 }), null);

  const compA = compileAir(
    { ir: "1", name: "proj-a", fps: 30, size: "720p", duration: 2, tracks: [{ id: "t", kind: "visual", clips: [{ type: "component", ref: "HeroBadge", at: 0, for: 2 }] }] },
    { componentRegistry: regA },
  );
  const compB = compileAir(
    { ir: "1", name: "proj-b", fps: 30, size: "720p", duration: 2, tracks: [{ id: "t", kind: "visual", clips: [{ type: "component", ref: "HeroBadge", at: 0, for: 2 }] }] },
    { componentRegistry: regB },
  );

  const gA = compA.rootTimeline.tracks[0]?.clips[0] as GroupClip;
  const gB = compB.rootTimeline.tracks[0]?.clips[0] as GroupClip;
  assert.equal((gA.children[0] as { color: string }).color, "#ff0000");
  assert.equal(gA.timeScale, 2);
  assert.equal((gB.children[0] as { color: string }).color, "#00ff00");
  assert.equal(gB.holdFrames, 3);
});

test("expandComponentClip resolves string/percent timings and forwards timeScale, loop, holdFrames, timeRemap", () => {
  const registry = componentSet();
  const childComp = defineComponent(
    "VoiceBeat",
    () => ({
      tracks: [
        { name: "v", kind: "visual", clips: [{ type: "solid", color: "#123456", start: "12f", duration: "50%" }] },
        { name: "a", kind: "audio", clips: [{ type: "audio", src: "beat.wav", start: "12f", duration: "24f" }] },
      ],
    }),
    { registry, holdFrames: 2 },
  );

  const timeRemap: readonly [number, number][] = [[0, 0], [1, 0.5]];
  const expanded = expandComponentClip(
    {
      type: "component",
      ref: childComp.name,
      start: "24f",
      duration: "2s",
      timeScale: 2,
      loop: true,
      timeRemap,
    },
    0,
    { registry, fps: 24, totalDuration: 4 },
  );
  assert.ok(expanded);
  assert.equal(expanded.group.timeScale, 2);
  assert.equal(expanded.group.holdFrames, 2);
  assert.equal(expanded.group.loop, true);
  assert.deepEqual(expanded.group.timeRemap, timeRemap);

  const visualChild = expanded.group.children[0]!;
  assert.equal(visualChild.start, 0.5);
  assert.equal(visualChild.duration, 1);

  const hoistedAudio = expanded.audio[0] as AudioClip & { speed?: number; timeScale?: number; holdFrames?: number; loop?: boolean | "pingpong" };
  assert.ok(hoistedAudio);
  assert.equal(hoistedAudio.start, 1.25);
  assert.equal(hoistedAudio.duration, 0.5);
  assert.equal(hoistedAudio.speed, 2);
  assert.equal(hoistedAudio.timeScale, 2);
  assert.equal(hoistedAudio.holdFrames, 2);
  assert.equal(hoistedAudio.loop, true);
});

test("defineCharacter, defineMotion, manifest validation, AIR motionRef, inspect, and HMR welcome integrate cleanly", async () => {
  const charDef = defineCharacter({
    id: "hero",
    componentId: "HeroRig",
    rigRoot: "torso",
    mouthVisemes: ["rest", "AI", "O"],
    assetTags: ["lead"],
    motionRefs: ["pop-enter"],
  });
  const motionDef = defineMotion({
    id: "pop-enter",
    preset: "popIn",
    transform: { skewX: 4 },
  });
  assert.equal(charDef.kind, "character");
  assert.equal(motionDef.kind, "motion");

  const reg = componentSet();
  const rig = defineComponent("HeroRig", () => ({
    tracks: [{ name: "rig", clips: [{ type: "solid", color: "#fff", start: 0, duration: 2 }] }],
  }), { registry: reg });
  const motions = motionSet([
    { id: "pop-enter", preset: "popIn", transform: { skewX: 5 }, keyframes: { scale: [[0, 0.75], [0.4, 1]] } },
    { id: "bounce", easing: "easeOutBounce", keyframes: { y: [[0, 0], [0.5, -20], [1, 0]] } },
  ]);

  const doc = compose({ name: "char-scene", size: [320, 180], fps: 24, duration: 2 }, [
    component(rig, {}, { registry: reg }).for(2).motion("pop-enter"),
    text("Hi").for(2).motion("bounce"),
  ]);
  const compiled = compileAir(doc, { componentRegistry: reg, motionRegistry: motions });
  const heroGroup = compiled.rootTimeline.tracks[0]?.clips[0] as GroupClip;
  assert.equal(heroGroup.transform?.skewX, 5);
  assert.ok(heroGroup.keyframes && "scale" in heroGroup.keyframes);
  const hiText = compiled.rootTimeline.tracks[1]?.clips[0] as { keyframes?: Record<string, unknown> } | undefined;
  assert.ok(hiText?.keyframes && "y" in hiText.keyframes);

  assert.throws(
    () => compileAir(compose({}, [solid("#000").for(1).motion("missing-motion")]), { motionRegistry: motions }),
    (err: { code?: string }) => err.code === ErrorCode.CC3007,
  );

  const root = mkdtempSync(join(tmpdir(), "cinecode-manifest-"));
  try {
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, "cinecode.json"), JSON.stringify({ schemaVersion: 2, project: { entry: "./main.ts" }, video: { width: 160, height: 90, fps: 24 } }));
    writeFileSync(join(root, "src", "intro.ts"), "export default { tracks: [{ name: 'v', clips: [{ type: 'solid', color: '#112233', start: 0, duration: 1 }] }] };\n");
    writeFileSync(
      join(root, "main.ts"),
      `export default {
        characters: [
          { id: "hero", componentId: "HeroRig", mouthVisemes: ["rest", "AI"], motionRefs: ["pop-enter"] },
          { id: "unused-char", componentId: "OtherRig" }
        ],
        motions: [
          { id: "pop-enter", preset: "popIn" },
          { id: "unused-motion", preset: "float" }
        ],
        scenes: [{ id: "intro", file: "./src/intro.ts", duration: 1, characterRefs: ["hero"] }],
        timelines: [{ id: "main", sceneRefs: ["intro"], motionRefs: ["pop-enter"] }]
      };`,
    );

    const resolver = createProjectResolver({ root });
    const resolved = await resolver.resolve();
    assert.equal(resolved.manifest?.manifest.characters?.length, 2);
    assert.equal(resolved.manifest?.manifest.motions?.length, 2);

    const val = await validateManifestDocument(resolved.manifest!.manifest, {
      rootDir: root,
      manifestPath: resolved.manifestPath,
      config: normalizeConfig({ schemaVersion: 2 }),
    });
    assert.equal(val.valid, true);
    const warnings = referenceWarnings(resolved.manifest!.manifest);
    assert.ok(warnings.some((w) => w.code === ErrorCode.CC3009 && w.message.includes('"unused-char"')));
    assert.ok(warnings.some((w) => w.code === ErrorCode.CC3009 && w.message.includes('"unused-motion"')));

    let out = "";
    const inspectCode = await runCli(["node", "cinecode", "inspect", "--root", root, "--json"], {
      stdout: (s) => { out += s; },
      stderr: () => undefined,
    });
    assert.equal(inspectCode, 0);
    const parsedInspect = JSON.parse(out);
    const resultPayload = parsedInspect.result ?? parsedInspect;
    assert.equal(resultPayload.characters?.length, 2);
    assert.equal(resultPayload.motions?.length, 2);

    const graph = new ModuleGraph(resolved.manifest!, root);
    const welcome = buildWelcomePayload(graph) as { characters?: unknown[]; motions?: unknown[] };
    assert.equal(welcome.characters?.length, 2);
    assert.equal(welcome.motions?.length, 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
