import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { getDefaultConfig } from "../../config/schema.js";
import type { Composition } from "../../core/types/index.js";
import type { ManifestProject } from "../../manifest/index.js";
import { PreviewHost } from "../server.js";

function makeStudioFixture() {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-8t3-"));
  mkdirSync(join(dir, "src"), { recursive: true });
  mkdirSync(join(dir, "media"), { recursive: true });
  writeFileSync(join(dir, "src", "main.ts"), "export default {};\n");
  const config = getDefaultConfig();
  const comp: Composition = {
    name: "main",
    width: 120,
    height: 80,
    fps: 30,
    duration: 1,
    background: "#101820",
    audio: { sampleRate: 48000, channels: 2, masterVolume: 1 },
    rootTimeline: {
      tracks: [
        {
          name: "main",
          kind: "visual",
          clips: [{ type: "solid", name: "bg", color: "#223344", start: 0, duration: 1 } as never],
        },
      ],
    },
  };
  const project: ManifestProject = {
    rootDir: dir,
    entryPath: join(dir, "main.ts"),
    config,
    hasManifest: true,
    manifest: { timelines: [{ id: "main", name: "Main", file: "./src/main.ts", sceneRefs: [] }] },
  };
  return { dir, config, comp, project };
}

test("8.T3 PreviewHost HTTP E2E serves Studio HTML, every imported panel module, capabilities & mode flags", async () => {
  const { dir, config, comp, project } = makeStudioFixture();
  const devHost = new PreviewHost({
    mode: "dev",
    config,
    project,
    rootDir: dir,
    port: 0,
    host: "127.0.0.1",
    hmr: false,
    configPath: "",
    overrideComposition: comp,
  });

  try {
    await devHost.start();
    const base = devHost.url;

    const indexRes = await fetch(`${base}/`);
    assert.equal(indexRes.status, 200);
    assert.ok(indexRes.headers.get("content-security-policy")?.includes("script-src 'self' 'nonce-"));
    const html = await indexRes.text();
    const assetMatches = [...html.matchAll(/\/assets\/([a-zA-Z0-9_./-]+)/g)].map((m) => `/assets/${m[1]}`);
    assert.ok(assetMatches.includes("/assets/styles.css"));
    assert.ok(assetMatches.includes("/assets/studio-shell.js"));

    // Follow every relative module import inside /assets/ recursively over live HTTP
    const visited = new Set<string>();
    const queue: string[] = [...assetMatches];
    while (queue.length > 0) {
      const path = queue.shift();
      if (!path || visited.has(path)) continue;
      visited.add(path);
      const res = await fetch(`${base}${path}`);
      assert.equal(res.status, 200, `expected 200 for ${path}`);
      const text = await res.text();
      assert.ok(text.length > 0);
      if (path.endsWith(".js")) {
        const baseDir = path.slice(0, path.lastIndexOf("/") + 1);
        for (const imp of text.matchAll(/from\s+["'](\.[^"']+\.js)["']/g)) {
          if (!imp[1]) continue;
          const next = new URL(imp[1], `http://localhost${baseDir}`).pathname;
          if (!visited.has(next)) queue.push(next);
        }
      }
    }
    assert.ok(visited.has("/assets/panels/timeline-nle.js"));
    assert.ok(visited.has("/assets/panels/three-studio.js"));
    assert.ok(visited.has("/assets/panels/error-overlay.js"));
    assert.ok(visited.has("/assets/panels/profiler.js"));
    assert.ok(visited.has("/assets/panels/workspace-router.js"));

    // Encoded traversal rejected over HTTP
    const travRes = await fetch(`${base}/assets/%2e%2e/package.json`);
    assert.equal(travRes.status, 404);

    // Dev mode capabilities
    const devCapsRes = await fetch(`${base}/api/studio/capabilities`);
    assert.equal(devCapsRes.status, 200);
    const devCaps = await devCapsRes.json() as { mode: string; readOnly: boolean; hasWriteToken: boolean };
    assert.equal(devCaps.mode, "dev");
    assert.equal(devCaps.readOnly, false);
    assert.equal(devCaps.hasWriteToken, true);

    // Preview mode capabilities lock write controls cleanly
    const roHost = new PreviewHost({
      mode: "preview",
      config,
      project,
      rootDir: dir,
      port: 0,
      host: "127.0.0.1",
      hmr: false,
      configPath: "",
      overrideComposition: comp,
    });
    try {
      await roHost.start();
      const roCapsRes = await fetch(`${roHost.url}/api/studio/capabilities`);
      assert.equal(roCapsRes.status, 200);
      const roCaps = await roCapsRes.json() as { mode: string; readOnly: boolean; hasWriteToken: boolean };
      assert.equal(roCaps.mode, "preview");
      assert.equal(roCaps.readOnly, true);
      assert.equal(roCaps.hasWriteToken, false);
    } finally {
      await roHost.stop();
    }
  } finally {
    await devHost.stop();
    rmSync(dir, { recursive: true, force: true });
  }
});
