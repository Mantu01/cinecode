import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createProjectResolver } from "../../../dist/esm/cli/resolve/project-resolver.js";
import {
  composeAudioComposition,
  composeImageComposition,
  validateManifestDocument,
} from "../../../dist/esm/manifest/index.js";
import { renderFrame } from "../../../dist/esm/renderer/engine.js";

test("defineMain, defineTimeline, defineScene, defineImage, and defineAudio resolve, validate, and render", async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "cinecode-define-parity-")));
  try {
    const pkgUrl = new URL("../../../dist/esm/index.js", import.meta.url).href;
    const coreUrl = new URL("../../../dist/esm/core/index.js", import.meta.url).href;
    mkdirSync(join(dir, "src", "scenes"), { recursive: true });
    mkdirSync(join(dir, "src", "images"), { recursive: true });
    mkdirSync(join(dir, "src", "audio"), { recursive: true });

    writeFileSync(
      join(dir, "cinecode.config.ts"),
      `import { defineConfig } from "${pkgUrl}";\nexport default defineConfig({ schemaVersion: 2, video: { width: 160, height: 90, fps: 10 } });\n`,
      "utf8",
    );
    writeFileSync(
      join(dir, "src", "scenes", "intro.ts"),
      [
        `import { defineScene } from "${pkgUrl}";`,
        `import { solid, track, timeline } from "${coreUrl}";`,
        `export default defineScene({`,
        `  name: "intro",`,
        `  duration: 1,`,
        `  build: () => timeline(track("bg", [solid("#1e40af", { start: 0, duration: 1, width: 160, height: 90 })])),`,
        `});`,
      ].join("\n"),
      "utf8",
    );
    writeFileSync(
      join(dir, "src", "timeline.ts"),
      [
        `import { defineTimeline } from "${pkgUrl}";`,
        `import { solid, track, timeline } from "${coreUrl}";`,
        `export default defineTimeline(timeline(track("v", [solid("#047857", { start: 0, duration: 1, width: 160, height: 90 })])));`,
      ].join("\n"),
      "utf8",
    );
    writeFileSync(
      join(dir, "src", "images", "poster.ts"),
      [
        `import { defineImage } from "${pkgUrl}";`,
        `import { solid } from "${coreUrl}";`,
        `export default defineImage({ width: 80, height: 40, build: (ctx) => solid("#dc2626", { width: ctx.width, height: ctx.height }) });`,
      ].join("\n"),
      "utf8",
    );
    writeFileSync(
      join(dir, "src", "audio", "tone.ts"),
      [
        `import { defineAudio } from "${pkgUrl}";`,
        `export default defineAudio({ sampleRate: 48000, channels: 2, duration: 0.5, generate: (ctx) => { for (let i = 0; i < ctx.lengthSamples; i++) ctx.write(i, 0.2, 0.2); } });`,
      ].join("\n"),
      "utf8",
    );
    writeFileSync(
      join(dir, "main.ts"),
      [
        `import { defineMain } from "${pkgUrl}";`,
        `export default defineMain({`,
        `  images: [{ id: "poster", file: "./src/images/poster.ts" }],`,
        `  audio: [{ id: "tone", file: "./src/audio/tone.ts", duration: 0.5 }],`,
        `  scenes: [{ id: "intro", file: "./src/scenes/intro.ts", duration: 1 }],`,
        `  timelines: [{ id: "main", sceneRefs: ["intro"], audioRef: ["tone"] }, { id: "alt", file: "./src/timeline.ts" }],`,
        `});`,
      ].join("\n"),
      "utf8",
    );

    const resolver = createProjectResolver({ root: dir, timeline: "main", requireSelection: true });
    const res = await resolver.resolve();
    assert.ok(res.manifest);

    const validation = await validateManifestDocument(res.manifest.manifest, {
      rootDir: dir,
      manifestPath: res.manifestPath,
      config: res.config,
      moduleCache: res.manifest.moduleCache,
    });
    assert.equal(validation.valid, true, validation.errors.map((e) => e.message).join("; "));

    const [timelineComp] = await resolver.selected();
    assert.ok(timelineComp);
    assert.ok(timelineComp.audioPlacements && timelineComp.audioPlacements.length === 1);
    const frame0 = await renderFrame(timelineComp, 0, 1);
    assert.equal(frame0.canvas.width, 160);
    assert.equal(frame0.canvas.height, 90);

    const imageComp = await composeImageComposition(res.manifest, "poster");
    assert.equal(imageComp.width, 80);
    assert.equal(imageComp.height, 40);
    const posterFrame = await renderFrame(imageComp, 0, 2);
    assert.equal(posterFrame.canvas.width, 80);

    const audioComp = await composeAudioComposition(res.manifest, "tone");
    assert.equal(audioComp.audio?.sampleRate, 48000);
    assert.ok((audioComp.rootTimeline.tracks[0]?.clips[0] as { buffer?: { length: number } }).buffer?.length === 24000);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
