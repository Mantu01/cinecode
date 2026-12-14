import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { getDefaultConfig } from "../../../dist/esm/config/schema.js";
import type { Composition } from "../../../dist/esm/core/types/index.js";
import type { ManifestProject } from "../../../dist/esm/manifest/index.js";
import { createScene3d, box3d } from "../../../dist/esm/model-3d/scene-builder.js";
import { PreviewHost } from "../../../dist/esm/dev/server.js";
import type { WsClient } from "../../../dist/esm/dev/transport.js";

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out.sort();
}

test("Studio /scene-state, /pdf-page/:page, upfront LUFS /waveform, rich /meta, profiler & 0-write stream exports", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cinecode-p7-routes-"));
  mkdirSync(join(dir, "src"), { recursive: true });
  mkdirSync(join(dir, "media"), { recursive: true });

  const sceneBuilder = createScene3d("spin-stage");
  const mat = sceneBuilder.addMaterial({ name: "blue", baseColor: [0.2, 0.5, 0.9, 1], metallic: 0.2, roughness: 0.4 });
  const mIdx = sceneBuilder.addMesh("cube", box3d(1, 1, 1), mat);
  sceneBuilder.addNode({ name: "spinner", meshIndex: mIdx, spin: [0, Math.PI, 0] });
  sceneBuilder.addCamera({ name: "heroCam", position: [0, 1, 5], target: [0, 0, 0] });
  const builtScene = sceneBuilder.build();

  const comp: Composition = {
    name: "studio",
    width: 160,
    height: 120,
    fps: 30,
    duration: 2,
    background: "#101820",
    audio: { sampleRate: 22050, channels: 1, masterVolume: 1 },
    chapters: [{ time: 0, title: "Opening" }],
    outputs: [{ path: "studio.mp4", format: "mp4" }],
    rootTimeline: {
      tracks: [
        {
          name: "visual-bg",
          kind: "visual",
          clips: [{ type: "solid", name: "bg", color: "#101820", start: 0, duration: 2 } as never],
        },
        {
          name: "visual-shape",
          kind: "visual",
          clips: [{ type: "shape", name: "card", shapeType: "rectangle", x: 10, y: 10, width: 40, height: 30, fill: "#33cc99", start: 0, duration: 2 } as never],
        },
        {
          name: "visual-dataviz",
          kind: "visual",
          clips: [{ type: "dataViz", name: "rev-chart", chartType: "bar", data: [{ label: "Q1", value: 10 }, { label: "Q2", value: 25 }], yAxisLabel: "USD", colors: ["#38bdf8"], start: 0, duration: 2 } as never],
        },
        {
          name: "visual-3d",
          kind: "visual",
          clips: [{ type: "model3d", name: "spin-box", src: "procedural://spin", scene3d: builtScene, start: 0, duration: 2 } as never],
        },
        {
          name: "subs",
          kind: "subtitle",
          clips: [
            { type: "subtitle", name: "sub-track", text: "1\n00:00:00,000 --> 00:00:01,500\nActual parsed caption", start: 0, duration: 2 } as never,
          ],
        },
      ],
    },
  };

  writeFileSync(
    join(dir, "src", "bgm.ts"),
    [
      "export default {",
      '  kind: "audio", sampleRate: 22050, channels: 1, duration: 0.6,',
      "  generate(ctx) { for (let i = 0; i < ctx.lengthSamples; i += 1) ctx.write(i, Math.sin(i * 0.1) * 0.4); },",
      "};",
    ].join("\n"),
  );
  writeFileSync(join(dir, "main.ts"), "export default {};\n");
  const snapshotBefore = walkFiles(dir);

  const config = getDefaultConfig();
  const project: ManifestProject = {
    rootDir: dir,
    entryPath: join(dir, "main.ts"),
    config,
    hasManifest: true,
    manifest: {
      audio: [{ id: "bgm", name: "BGM", file: "./src/bgm.ts", sampleRate: 22050, channels: 1, duration: 0.6 }],
      timelines: [{ id: "studio", name: "Studio", file: "./main.ts", sceneRefs: [] }],
    },
  };

  const host = new PreviewHost({
    mode: "preview",
    readOnly: true,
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
    await host.start();
    const base = host.url;

    // 1. /meta exposes real dataVizSeries, parsed subtitle cues, outputs, chapters, and pages
    const meta = await (await fetch(`${base}/api/studio/nodes/studio/meta`)).json() as {
      dataVizSeries: Array<{ chartType: string; labels: string[]; unit: string }>;
      tracks: Array<{ kind: string; clips: Array<{ cues?: Array<{ text: string }> }> }>;
      outputs: unknown[];
      chapters: unknown[];
      pages: number;
      isSingleStill: boolean;
    };
    assert.equal(meta.dataVizSeries.length, 1);
    assert.equal(meta.dataVizSeries[0]!.chartType, "bar");
    assert.deepEqual(meta.dataVizSeries[0]!.labels, ["Q1", "Q2"]);
    assert.equal(meta.dataVizSeries[0]!.unit, "USD");
    const subTrack = meta.tracks.find((t) => t.kind === "subtitle");
    assert.equal(subTrack?.clips[0]?.cues?.[0]?.text, "Actual parsed caption");
    assert.equal(meta.outputs.length, 1);
    assert.equal(meta.chapters.length, 1);
    assert.equal(meta.isSingleStill, false);
    assert.ok(meta.pages >= 30);

    // 2. /scene-state?frame=0 vs frame=15 reflects live animated spin matrix and dynamic camera list
    const ss0 = await (await fetch(`${base}/api/studio/nodes/studio/scene-state?frame=0`)).json() as {
      nodes: Array<{ name: string; matrix: number[] }>;
      cameras: Array<{ name: string }>;
    };
    const ss15 = await (await fetch(`${base}/api/studio/nodes/studio/scene-state?frame=15`)).json() as {
      nodes: Array<{ name: string; matrix: number[] }>;
    };
    assert.ok(ss0.cameras.some((c) => c.name === "heroCam"));
    assert.notDeepEqual(ss0.nodes[0]?.matrix, ss15.nodes[0]?.matrix, "Spinning 3D node matrix must advance across frames");

    // 3. /pdf-page/:page renders real page PNG and validates page bounds
    const p0 = await fetch(`${base}/api/studio/nodes/studio/pdf-page/0`);
    const p0Buf = await p0.arrayBuffer();
    assert.equal(p0.status, 200, Buffer.from(p0Buf).toString("utf8"));
    assert.equal(p0.headers.get("content-type"), "image/png");
    assert.equal(p0.headers.get("x-cinecode-page"), "0");
    assert.ok(p0Buf.byteLength > 0);
    assert.equal((await fetch(`${base}/api/studio/nodes/studio/pdf-page/-1`)).status, 400);
    assert.equal((await fetch(`${base}/api/studio/nodes/studio/pdf-page/9999`)).status, 404);

    // 4. Upfront LUFS + dBTP metrics inside /waveform
    const wf = await (await fetch(`${base}/api/studio/nodes/bgm/waveform?buckets=32`)).json() as {
      integratedLufs: number;
      shortTermLufs: number;
      truePeakDb: number;
    };
    assert.equal(typeof wf.integratedLufs, "number");
    assert.equal(typeof wf.shortTermLufs, "number");
    assert.equal(typeof wf.truePeakDb, "number");
    assert.ok(Number.isFinite(wf.integratedLufs) && wf.integratedLufs < 0 && wf.integratedLufs > -90);
    assert.ok(Number.isFinite(wf.truePeakDb));

    // 5. /api/studio/export/stream headers and magic bytes across formats with 0 project disk writes
    const webpRes = await fetch(`${base}/api/studio/export/stream?target=studio&format=webp&frame=0`);
    assert.equal(webpRes.status, 200);
    assert.equal(webpRes.headers.get("content-type"), "image/webp");
    assert.ok(webpRes.headers.get("content-disposition")?.includes("attachment;"));
    const webpBuf = Buffer.from(await webpRes.arrayBuffer());
    assert.equal(webpBuf.subarray(0, 4).toString("ascii"), "RIFF");
    assert.equal(webpBuf.subarray(8, 12).toString("ascii"), "WEBP");

    const svgRes = await fetch(`${base}/api/studio/export/stream?target=studio&format=svg&frame=0`);
    assert.equal(svgRes.status, 200);
    assert.ok(svgRes.headers.get("content-type")?.includes("image/svg+xml"));
    assert.ok((await svgRes.text()).includes("<svg"));

    const pdfRes = await fetch(`${base}/api/studio/export/stream?target=studio&format=pdf&frame=0`);
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get("content-type"), "application/pdf");
    assert.equal(Buffer.from(await pdfRes.arrayBuffer()).subarray(0, 5).toString("ascii"), "%PDF-");

    const csvRes = await fetch(`${base}/api/studio/export/stream?target=studio&format=csv`);
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.headers.get("content-type")?.includes("text/csv"));
    const csvText = await csvRes.text();
    assert.ok(csvText.includes("Q1") && csvText.includes("25"));

    const wavRes = await fetch(`${base}/api/studio/export/stream?target=bgm&format=wav`);
    assert.equal(wavRes.status, 200);
    assert.equal(wavRes.headers.get("content-type"), "audio/wav");
    assert.equal(Buffer.from(await wavRes.arrayBuffer()).subarray(0, 4).toString("ascii"), "RIFF");

    // 6. WS frame telemetry emits per-clip timing profile
    const wsSent: Array<Record<string, unknown>> = [];
    const client: WsClient = { id: 1, ip: "127.0.0.1", send: (m) => wsSent.push(m as Record<string, unknown>), sendBinary() {}, close() {} };
    await host.dispatchWsMessage(client, { type: "hello" });
    await host.dispatchWsMessage(client, { type: "select", node: "studio" });
    await host.dispatchWsMessage(client, { type: "frame/request", frame: 0, scale: 1, pass: "final", requestSeq: 3 });
    await new Promise((r) => setTimeout(r, 250));
    const frameMsg = wsSent.filter((m) => m.type === "frame" && m.requestSeq === 3).at(-1) as { profile?: { clips: Array<{ type: string }> } } | undefined;
    assert.ok(frameMsg?.profile, "ServerFrameMessage should include per-clip profiler telemetry");
    assert.ok((frameMsg.profile.clips.length ?? 0) >= 1);

    assert.equal(existsSync(join(dir, ".cinecode")), false);
    assert.deepEqual(walkFiles(dir), snapshotBefore);
  } finally {
    await host.stop();
    rmSync(dir, { recursive: true, force: true });
  }
});
