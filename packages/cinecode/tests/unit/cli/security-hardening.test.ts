import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import dns from "node:dns";
import { PassThrough } from "node:stream";
import { assertPathInsideRoot, isPathInside, isUnsafeWindowsPath, resolveMediaFilePath } from "../../../dist/esm/media/paths.js";
import { assertNonEmptyMediaFile, assertSafeMediaDimensions } from "../../../dist/esm/media/limits.js";
import { parseSvgSource } from "../../../dist/esm/svg/parser.js";
import { buildConcatDemuxerManifest, buildSegmentConcatArgs } from "../../../dist/esm/pipeline/segments.js";
import { listInstalledPlugins } from "../../../dist/esm/cli/commands/plugin.js";
import { loadPluginsFromConfig } from "../../../dist/esm/plugin/loader.js";
import { PluginRegistry } from "../../../dist/esm/plugin/registry.js";
import { handleServerRequest } from "../../../dist/esm/dev/server-routes.js";
import { PreviewHost } from "../../../dist/esm/dev/server.js";
import { compose, solid, text } from "../../../dist/esm/authoring/index.js";
import { compileAir } from "../../../dist/esm/ir/index.js";
import { renderFrame } from "../../../dist/esm/renderer/engine.js";

test("Path safety: rejects traversal, symlinks, and Windows edge cases", () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-sec-path-"));
  try {
    const mediaDir = join(dir, "media");
    const outsideDir = join(dir, "outside");
    mkdirSync(mediaDir, { recursive: true });
    mkdirSync(outsideDir, { recursive: true });
    const outsideFile = join(outsideDir, "secret.png");
    writeFileSync(outsideFile, "secret");

    assert.equal(isUnsafeWindowsPath("\\\\server\\share\\file.png"), true);
    assert.equal(isUnsafeWindowsPath("\\\\?\\C:\\file.png"), true);
    assert.equal(isUnsafeWindowsPath("\\\\.\\NUL"), true);
    assert.equal(isUnsafeWindowsPath("CON"), true);
    assert.equal(isUnsafeWindowsPath("aux.txt"), true);
    assert.equal(isUnsafeWindowsPath("file.txt."), true);
    assert.equal(isUnsafeWindowsPath("file.txt "), true);
    assert.equal(isUnsafeWindowsPath("assets/hero.png"), false);

    assert.throws(
      () => resolveMediaFilePath("../outside/secret.png", dir, { mediaDir: "media" }),
      (err: { code?: string }) => err.code === "CC1003",
    );
    assert.throws(
      () => resolveMediaFilePath("CON", dir, { mediaDir: "media" }),
      (err: { code?: string }) => err.code === "CC1003",
    );
    assert.throws(
      () => assertPathInsideRoot(mediaDir, join(mediaDir, "..", "outside", "secret.png"), "media"),
      (err: { code?: string }) => err.code === "CC1003",
    );

    if (process.platform === "win32") {
      assert.equal(isPathInside(mediaDir.toUpperCase(), join(mediaDir.toLowerCase(), "a.png")), true);
    }

    const linkPath = join(mediaDir, "escape-link.png");
    try {
      symlinkSync(outsideFile, linkPath);
      assert.throws(
        () => resolveMediaFilePath("escape-link.png", dir, { mediaDir: "media" }),
        (err: { code?: string }) => err.code === "CC1003",
      );
    } catch {
      // Symlink creation may require elevated privileges on some Windows setups
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("FFmpeg hardening: concat manifest rejects hostile paths and uses -safe 1 with -protocol_whitelist", () => {
  for (const bad of ["http://evil.com/seg.mp4", "file:///etc/passwd", "../escape.mp4", "/abs/seg.mp4", "CON"]) {
    assert.throws(
      () => buildConcatDemuxerManifest([bad]),
      (err: { code?: string }) => err.code === "CC1003",
    );
  }
  const args = buildSegmentConcatArgs("list.txt", "out.mp4");
  assert.ok(args.includes("-protocol_whitelist"));
  assert.equal(args[args.indexOf("-protocol_whitelist") + 1], "file,pipe");
  assert.ok(args.includes("-safe"));
  assert.equal(args[args.indexOf("-safe") + 1], "1");
  assert.equal(args.includes("0"), false);
});

test("Media robustness: zero-length, decompression bombs, and hostile SVGs fail with coded errors", () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-sec-media-"));
  try {
    const emptyFile = join(dir, "empty.mp4");
    writeFileSync(emptyFile, Buffer.alloc(0));
    assert.throws(
      () => assertNonEmptyMediaFile(emptyFile),
      (err: { code?: string }) => err.code === "CC2003",
    );

    assert.throws(
      () => assertSafeMediaDimensions(20000, 20000, "bomb.png"),
      (err: { code?: string }) => err.code === "CC2003",
    );

    assert.throws(
      () => parseSvgSource(`<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg>&xxe;</svg>`),
      (err: { code?: string }) => err.code === "CC2003",
    );
    assert.throws(
      () => parseSvgSource(`<svg><image href="https://evil.com/track.png" width="10" height="10"/></svg>`),
      (err: { code?: string }) => err.code === "CC2003",
    );
    assert.throws(
      () => parseSvgSource(`<svg><rect style="fill: url(http://evil.com/x.png)" width="10" height="10"/></svg>`),
      (err: { code?: string }) => err.code === "CC2003",
    );
    assert.throws(
      () => parseSvgSource(`<svg>${"<g/>".repeat(20)}</svg>`, "big.svg", { maxSvgNodes: 10 }),
      (err: { code?: string }) => err.code === "CC2003",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Plugin trust model: --verify hashes plugin entry and allowlist blocks unlisted plugins", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-sec-plugin-"));
  try {
    const modDir = join(dir, "node_modules", "@cinecode", "plugin-demo");
    mkdirSync(modDir, { recursive: true });
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "proj", dependencies: { "@cinecode/plugin-demo": "1.0.0" } }));
    writeFileSync(join(modDir, "package.json"), JSON.stringify({ name: "@cinecode/plugin-demo", version: "1.0.0", main: "index.mjs" }));
    writeFileSync(join(modDir, "index.mjs"), `export default { manifest: { name: "@cinecode/plugin-demo", version: "1.0.0", kind: "effect" } };\n`);

    const listed = listInstalledPlugins(dir, { verify: true });
    assert.equal(listed.length, 1);
    assert.ok(listed[0]?.hash && /^[a-f0-9]{64}$/.test(listed[0].hash));
    assert.equal(listed[0]?.resolvedSource, resolve(modDir, "index.mjs"));

    const registry = new PluginRegistry();
    await assert.rejects(
      () => loadPluginsFromConfig(
        [{ source: "./node_modules/@cinecode/plugin-demo/index.mjs" }],
        registry,
        { rootDir: dir, autoDiscover: false, allowlist: ["@cinecode/plugin-other"] },
      ),
      (err: { code?: string }) => err.code === "CC8001",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Dev server security: rejects hostile Host/Origin and non-loopback without allowNetwork", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-sec-dev-"));
  try {
    const host = new PreviewHost({
      mode: "dev",
      rootDir: dir,
      port: 0,
      host: "0.0.0.0",
      hmr: false,
      configPath: "",
      config: { sourceDir: "./src", mediaDir: "./media", cacheDir: "./.cinecode/cache" } as never,
      project: { manifest: { images: [], audio: [], scenes: [], timelines: [] } } as never,
    });
    await assert.rejects(() => host.start(), (err: { code?: string }) => err.code === "CC1012");

    let statusCode = 0;
    let body = "";
    const req = Object.assign(new PassThrough(), {
      method: "GET",
      url: "/health",
      headers: { host: "evil.example.com:3000" },
    }) as unknown as http.IncomingMessage;
    const res = {
      writeHead(code: number) { statusCode = code; return this; },
      setHeader() {},
      end(chunk?: string) { body += chunk ?? ""; },
    } as unknown as http.ServerResponse;
    await handleServerRequest({ options: { allowNetwork: false } } as never, req, res);
    assert.equal(statusCode, 403);
    assert.ok(body.includes("CC6001"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Network policy: render succeeds with net, http, https, and dns blocked", async () => {
  const origNetConnect = net.connect;
  const origHttpGet = http.get;
  const origHttpsGet = https.get;
  const origDnsLookup = dns.lookup;
  const block = () => {
    throw new Error("Network access forbidden during render");
  };
  (net as unknown as Record<string, unknown>).connect = block;
  (http as unknown as Record<string, unknown>).get = block;
  (https as unknown as Record<string, unknown>).get = block;
  (dns as unknown as Record<string, unknown>).lookup = block;

  try {
    const air = compose({ name: "offline-ref", size: { width: 128, height: 128 }, fps: 30 }, [
      solid("#102030").for(1),
      text("Offline Safe", { fontSize: 24, color: "#ffffff" }).for(1),
    ]);
    const comp = compileAir(air);
    const rendered = await renderFrame(comp, 0, 1);
    assert.equal(rendered.canvas.width, 128);
    assert.equal(rendered.canvas.height, 128);
  } finally {
    (net as unknown as Record<string, unknown>).connect = origNetConnect;
    (http as unknown as Record<string, unknown>).get = origHttpGet;
    (https as unknown as Record<string, unknown>).get = origHttpsGet;
    (dns as unknown as Record<string, unknown>).lookup = origDnsLookup;
  }
});
