import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { getViewerAsset, getViewerDocument, resolveViewerDir } from "../../../dist/esm/dev/viewer-assets.js";

const currentDir = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(currentDir, "../../..");
const srcStaticDir = join(pkgRoot, "src", "dev", "static");
const distViewerDir = join(pkgRoot, "dist", "viewer");

const EXPECTED_PANEL_FILES = [
  "styles.css",
  "studio-shell.js",
  "panels/dom.js",
  "panels/chrome.js",
  "panels/error-overlay.js",
  "panels/inspector.js",
  "panels/export-modal.js",
  "panels/profiler.js",
  "panels/workspace-router.js",
  "panels/timeline-nle.js",
  "panels/three-studio.js",
  "panels/glb-loader.js",
  "panels/pbr-shaders.js",
  "panels/graphic-loupe.js",
  "panels/pdf-studio.js",
  "panels/audio-daw.js",
  "panels/dataviz-panel.js",
  "panels/anime-stage.js",
  "panels/frame-transport.js",
  "panels/node-sidebar.js",
  "panels/timeline-clock.js",
  "panels/timeline-draw.js",
];

function collectJsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) collectJsFiles(full, out);
    else if (entry.name.endsWith(".js")) out.push(full);
  }
  return out;
}

test("getViewerDocument injects CSP nonce across source and built directories", () => {
  const resolved = resolveViewerDir();
  assert.ok(existsSync(join(resolved, "index.html")));

  const srcDoc = getViewerDocument(srcStaticDir);
  assert.ok(srcDoc.nonce.length >= 16);
  assert.equal(srcDoc.headers["X-Content-Type-Options"], "nosniff");
  assert.ok(srcDoc.headers["Content-Security-Policy"]?.includes(`'nonce-${srcDoc.nonce}'`));
  assert.ok(srcDoc.html.includes(`nonce="${srcDoc.nonce}"`));
  assert.equal(srcDoc.html.includes("{{NONCE}}"), false);
  assert.ok(srcDoc.html.includes("/assets/studio-shell.js"));

  if (existsSync(join(distViewerDir, "index.html"))) {
    const distDoc = getViewerDocument(distViewerDir);
    assert.ok(distDoc.html.includes(`nonce="${distDoc.nonce}"`));
    assert.ok(distDoc.html.includes("/assets/studio-shell.js"));
  }
});

test("getViewerAsset serves nested panel assets with MIME types and blocks path traversal", () => {
  for (const rel of EXPECTED_PANEL_FILES) {
    const asset = getViewerAsset(rel, srcStaticDir);
    assert.ok(asset, `expected asset ${rel} to resolve`);
    const expectedType = rel.endsWith(".css") ? "text/css; charset=utf-8" : "application/javascript; charset=utf-8";
    assert.equal(asset.contentType, expectedType);
    assert.ok(asset.content.length > 0);
  }

  const traversalInputs = [
    "../package.json",
    "../../../../../tests/package.json",
    "panels/../../src/dev/viewer-assets.ts",
    "panels/../../../package.json",
    "%2e%2e/package.json",
    "panels/../studio-shell.js",
    "panels\\..\\..\\package.json",
    "nonexistent.js",
  ];
  for (const bad of traversalInputs) {
    assert.equal(getViewerAsset(bad, srcStaticDir), null, `expected traversal input '${bad}' to be rejected`);
  }
});

test("All static browser JS modules pass node --check, size <400 lines, zero innerHTML and zero Math.random", () => {
  const jsFiles = collectJsFiles(srcStaticDir);
  assert.ok(jsFiles.length >= 13);
  for (const file of jsFiles) {
    execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
    const src = readFileSync(file, "utf8");
    const lineCount = src.split(/\r?\n/).length;
    assert.ok(lineCount < 400, `${file} exceeds 400 lines (${lineCount})`);
    assert.equal(src.includes("innerHTML"), false, `${file} must not use raw innerHTML`);
    assert.equal(src.includes("Math.random"), false, `${file} must not use Math.random`);
  }
});
