import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import test from "node:test";
import { getDefaultConfig } from "../../config/schema.js";
import type { Composition } from "../../core/types/index.js";
import type { ManifestProject } from "../../manifest/index.js";
import { PreviewHost } from "../server.js";
import type { WsClient } from "../transport.js";

function createBinaryMockReqRes(options: {
  readonly method?: string;
  readonly url?: string;
  readonly headers?: Record<string, string>;
  readonly body?: string;
}) {
  const req = Readable.from(options.body ? [Buffer.from(options.body)] : []) as unknown as IncomingMessage;
  (req as { method: string }).method = options.method ?? "GET";
  (req as { url: string }).url = options.url ?? "/";
  (req as { headers: Record<string, string> }).headers = {
    host: "127.0.0.1",
    ...(options.headers ?? {}),
  };

  let status = 200;
  const headers: Record<string, string> = {};
  const chunks: Buffer[] = [];
  const res = {
    setHeader(name: string, value: string) { headers[name.toLowerCase()] = value; },
    writeHead(code: number, hdrs?: Record<string, string>) {
      status = code;
      if (hdrs) {
        for (const [k, v] of Object.entries(hdrs)) headers[k.toLowerCase()] = v;
      }
      return res;
    },
    end(chunk?: string | Buffer) {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    },
  } as unknown as ServerResponse;

  return {
    req,
    res,
    getResponse: () => {
      const raw = Buffer.concat(chunks);
      return { status, headers, raw, text: raw.toString("utf8") };
    },
  };
}

async function waitFor(predicate: () => boolean, timeoutMs = 4000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error("Timed out waiting for export completion");
    await new Promise((r) => setTimeout(r, 10));
  }
}

test("7.T3 Studio REST endpoints serve capabilities, meta, wav/waveform, glb, svg, pdf and token-locked export", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-7t3-"));
  mkdirSync(join(dir, "src"), { recursive: true });
  mkdirSync(join(dir, "media"), { recursive: true });

  writeFileSync(
    join(dir, "src", "bgm.ts"),
    [
      "export default {",
      '  kind: "audio",',
      "  sampleRate: 22050,",
      "  channels: 1,",
      "  duration: 0.4,",
      "  generate(ctx) {",
      "    for (let i = 0; i < ctx.lengthSamples; i += 1) {",
      "      ctx.write(i, Math.sin(i * 0.1) * 0.5);",
      "    }",
      "  },",
      "};",
    ].join("\n"),
  );
  writeFileSync(join(dir, "src", "main.ts"), "export default {};\n");

  const config = getDefaultConfig();
  const comp: Composition = {
    name: "main",
    width: 120,
    height: 80,
    fps: 30,
    duration: 1,
    background: "#102030",
    audio: { sampleRate: 22050, channels: 1, masterVolume: 1 },
    rootTimeline: {
      tracks: [
        {
          name: "visual-0",
          kind: "visual",
          clips: [
            { type: "solid", name: "backdrop", color: "#102030", start: 0, duration: 1 } as never,
            { type: "rect", name: "card", x: 10, y: 10, width: 40, height: 30, fill: "#33cc99", start: 0, duration: 1 } as never,
            { type: "model3d", name: "hero-mesh", src: "hero.glb", start: 0, duration: 1, camera: { position: [0, 0, 5] } } as never,
          ],
        },
      ],
    },
  };

  const project: ManifestProject = {
    rootDir: dir,
    entryPath: join(dir, "main.ts"),
    config,
    hasManifest: true,
    manifest: {
      audio: [{ id: "bgm", name: "BGM", file: "./src/bgm.ts", sampleRate: 22050, channels: 1, duration: 0.4 }],
      timelines: [{ id: "main", name: "Main Timeline", file: "./src/main.ts", sceneRefs: [] }],
    },
  };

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
    // 1. Capabilities
    const capsReq = createBinaryMockReqRes({ url: "/api/studio/capabilities" });
    await devHost.dispatchRequest(capsReq.req, capsReq.res);
    const capsRes = capsReq.getResponse();
    assert.equal(capsRes.status, 200);
    const caps = JSON.parse(capsRes.text) as { mode: string; readOnly: boolean; hasWriteToken: boolean; nodes: unknown[] };
    assert.equal(caps.mode, "dev");
    assert.equal(caps.readOnly, false);
    assert.equal(caps.hasWriteToken, true);
    assert.ok(caps.nodes.length >= 2);

    // 2. Node meta
    const metaReq = createBinaryMockReqRes({ url: "/api/studio/nodes/main/meta" });
    await devHost.dispatchRequest(metaReq.req, metaReq.res);
    const metaRes = metaReq.getResponse();
    assert.equal(metaRes.status, 200);
    const meta = JSON.parse(metaRes.text) as { tracks: unknown[]; cameras: unknown[] };
    assert.equal(meta.tracks.length, 1);
    assert.ok(meta.cameras.length >= 1);

    // 3. Audio WAV full + sliced
    const wavFullReq = createBinaryMockReqRes({ url: "/api/studio/nodes/bgm/audio.wav" });
    await devHost.dispatchRequest(wavFullReq.req, wavFullReq.res);
    const wavFull = wavFullReq.getResponse();
    assert.equal(wavFull.status, 200);
    assert.equal(wavFull.headers["content-type"], "audio/wav");
    assert.equal(wavFull.raw.subarray(0, 4).toString("ascii"), "RIFF");
    assert.equal(wavFull.raw.subarray(8, 12).toString("ascii"), "WAVE");

    const wavSliceReq = createBinaryMockReqRes({ url: "/api/studio/nodes/bgm/audio.wav?start=0.1&duration=0.1" });
    await devHost.dispatchRequest(wavSliceReq.req, wavSliceReq.res);
    const wavSlice = wavSliceReq.getResponse();
    assert.equal(wavSlice.status, 200);
    assert.ok(wavSlice.raw.length < wavFull.raw.length && wavSlice.raw.length > 44);

    // 4. Waveform JSON
    const wfReq = createBinaryMockReqRes({ url: "/api/studio/nodes/bgm/waveform?buckets=32" });
    await devHost.dispatchRequest(wfReq.req, wfReq.res);
    const wf = JSON.parse(wfReq.getResponse().text) as { buckets: number; peaks: number[]; minMax: [number, number][] };
    assert.equal(wf.buckets, 32);
    assert.equal(wf.peaks.length, 32);
    assert.equal(wf.minMax.length, 32);

    // 5. Scene GLB binary (glTF 2.0 header) & 404 on non-3D node
    const glbReq = createBinaryMockReqRes({ url: "/api/studio/nodes/main/scene.glb" });
    await devHost.dispatchRequest(glbReq.req, glbReq.res);
    const glbRes = glbReq.getResponse();
    assert.equal(glbRes.status, 200);
    assert.equal(glbRes.headers["content-type"], "model/gltf-binary");
    assert.equal(glbRes.raw.readUInt32LE(0), 0x46546c67);
    assert.equal(glbRes.raw.readUInt32LE(4), 2);

    const noGlbReq = createBinaryMockReqRes({ url: "/api/studio/nodes/bgm/scene.glb" });
    await devHost.dispatchRequest(noGlbReq.req, noGlbReq.res);
    assert.equal(noGlbReq.getResponse().status, 404);

    // 6. SVG frame endpoint
    const svgReq = createBinaryMockReqRes({ url: "/api/studio/nodes/main/svg?frame=0" });
    await devHost.dispatchRequest(svgReq.req, svgReq.res);
    const svgRes = svgReq.getResponse();
    assert.equal(svgRes.status, 200);
    assert.ok(svgRes.text.includes("<svg"));

    // 7. PDF frame endpoint
    const pdfReq = createBinaryMockReqRes({ url: "/api/studio/nodes/main/pdf?frame=0" });
    await devHost.dispatchRequest(pdfReq.req, pdfReq.res);
    const pdfRes = pdfReq.getResponse();
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers["content-type"], "application/pdf");
    assert.equal(pdfRes.raw.subarray(0, 5).toString("ascii"), "%PDF-");

    // 8. Export auth, path traversal, read-only guard, and async export completion
    const wsSent: Record<string, unknown>[] = [];
    const client: WsClient = { id: 1, ip: "127.0.0.1", send: (m) => wsSent.push(m as Record<string, unknown>), sendBinary() {}, close() {} };
    await devHost.dispatchWsMessage(client, { type: "ping" });

    const noTok = createBinaryMockReqRes({ method: "POST", url: "/api/studio/export", body: JSON.stringify({ node: "main", format: "svg" }) });
    await devHost.dispatchRequest(noTok.req, noTok.res);
    assert.equal(noTok.getResponse().status, 403);

    const badPath = createBinaryMockReqRes({
      method: "POST",
      url: "/api/studio/export",
      headers: { "x-cinecode-token": devHost.writeToken },
      body: JSON.stringify({ node: "main", format: "svg", out: "../escape.svg" }),
    });
    await devHost.dispatchRequest(badPath.req, badPath.res);
    assert.equal(badPath.getResponse().status, 403);
    assert.equal((JSON.parse(badPath.getResponse().text) as { code: string }).code, "CC1003");

    const okExport = createBinaryMockReqRes({
      method: "POST",
      url: "/api/studio/export",
      headers: { "x-cinecode-token": devHost.writeToken },
      body: JSON.stringify({ node: "main", format: "svg", out: "shot.svg" }),
    });
    await devHost.dispatchRequest(okExport.req, okExport.res);
    const okRes = okExport.getResponse();
    assert.equal(okRes.status, 202);
    const job = JSON.parse(okRes.text) as { ok: boolean; jobId: string; outputPath: string };
    assert.equal(job.ok, true);
    await waitFor(() => wsSent.some((m) => m.type === "export:done" && m.jobId === job.jobId));
    assert.equal(existsSync(job.outputPath), true);
    assert.ok(readFileSync(job.outputPath, "utf8").includes("<svg"));

    // Preview mode (read-only) rejects POST /api/studio/export with 405
    const roHost = new PreviewHost({ mode: "preview", config, project, rootDir: dir, port: 0, host: "127.0.0.1", hmr: false, configPath: "", overrideComposition: comp });
    try {
      const roExport = createBinaryMockReqRes({
        method: "POST",
        url: "/api/studio/export",
        headers: { "x-cinecode-token": roHost.writeToken },
        body: JSON.stringify({ node: "main", format: "svg" }),
      });
      await roHost.dispatchRequest(roExport.req, roExport.res);
      assert.equal(roExport.getResponse().status, 405);
    } finally {
      await roHost.stop();
    }
  } finally {
    await devHost.stop();
    rmSync(dir, { recursive: true, force: true });
  }
});
