import assert from "node:assert/strict";
import { test } from "node:test";
import { buildVideoEncoderArgs } from "../../../dist/esm/encoder/index.js";
import { resolveRenderContent } from "../../../dist/esm/core/quality.js";
import { probeFfmpegCapabilities } from "../../../dist/esm/binary/capabilities.js";
import { resolveBinary } from "../../../dist/esm/binary/resolver.js";

function requireEncoder(name: string): boolean {
  try {
    const ffmpeg = resolveBinary("ffmpeg").path;
    const caps = probeFfmpegCapabilities(ffmpeg);
    return caps.encoders.includes(name);
  } catch {
    return false;
  }
}

const baseOpts = {
  fps: 30,
  width: 1920,
  height: 1080,
  crf: 17,
  preset: "slow",
  pixFmt: "yuv420p",
  format: "mp4" as const,
  outputPath: "out.mp4",
  tempDir: "/tmp/cinecode-test",
  overwrite: true,
};

test("NVENC arguments use p1-p7, tune hq, vbr, cq, spatial/temporal AQ and lookahead", () => {
  const args = buildVideoEncoderArgs({ ...baseOpts, backend: "nvenc", codec: "h264", preset: "slow", crf: 19 });
  assert.ok(args.includes("h264_nvenc"));
  assert.ok(args.includes("-preset") && args[args.indexOf("-preset") + 1] === "p6");
  assert.ok(args.includes("-tune") && args[args.indexOf("-tune") + 1] === "hq");
  assert.ok(args.includes("-rc") && args[args.indexOf("-rc") + 1] === "vbr");
  assert.ok(args.includes("-cq") && args[args.indexOf("-cq") + 1] === "19");
  assert.ok(args.includes("-spatial-aq") && args.includes("-temporal-aq") && args.includes("-rc-lookahead"));
});

test("AMF, QSV, VideoToolbox, and VAAPI builders emit expected flags", () => {
  const amf = buildVideoEncoderArgs({ ...baseOpts, backend: "amf", codec: "h265", preset: "fast", crf: 23 });
  assert.ok(amf.includes("hevc_amf"));
  assert.ok(amf.includes("-quality") && amf[amf.indexOf("-quality") + 1] === "balanced");
  assert.ok(amf.includes("-rc") && amf[amf.indexOf("-rc") + 1] === "cqp");
  assert.ok(amf.includes("-tag:v") && amf[amf.indexOf("-tag:v") + 1] === "hvc1");

  const qsv = buildVideoEncoderArgs({ ...baseOpts, backend: "qsv", codec: "h264", preset: "ultrafast", crf: 22 });
  assert.ok(qsv.includes("h264_qsv"));
  assert.ok(qsv.includes("-preset") && qsv[qsv.indexOf("-preset") + 1] === "veryfast");
  assert.ok(qsv.includes("-global_quality") && qsv[qsv.indexOf("-global_quality") + 1] === "22");
  assert.ok(qsv.includes("-look_ahead"));

  const vt = buildVideoEncoderArgs({ ...baseOpts, backend: "videotoolbox", codec: "h265", crf: 20 });
  assert.ok(vt.includes("hevc_videotoolbox"));
  assert.ok(vt.includes("-q:v"));
  assert.ok(vt.includes("-tag:v") && vt[vt.indexOf("-tag:v") + 1] === "hvc1");

  const vaapi = buildVideoEncoderArgs({ ...baseOpts, backend: "vaapi", codec: "h264", crf: 24 });
  assert.ok(vaapi.includes("h264_vaapi"));
  assert.ok(vaapi.includes("-rc_mode") && vaapi[vaapi.indexOf("-rc_mode") + 1] === "CQP");
  assert.ok(vaapi.includes("-pix_fmt") && vaapi[vaapi.indexOf("-pix_fmt") + 1] === "vaapi");
});

test("AV1 uses libsvtav1 across mp4, webm, mkv and rejects removed av1Encoder option", () => {
  for (const format of ["mp4", "webm", "mkv"] as const) {
    const args = buildVideoEncoderArgs({
      ...baseOpts,
      codec: "av1",
      format,
      preset: "medium",
      crf: 22,
      outputPath: `out.${format}`,
    });
    assert.ok(args.includes("libsvtav1"), format);
    assert.equal(args.includes("libaom-av1"), false, format);
    assert.ok(args.includes("-preset") && args[args.indexOf("-preset") + 1] === "4", format);
  }

  assert.throws(
    () => buildVideoEncoderArgs({ ...baseOpts, codec: "av1", av1Encoder: "aom" } as never),
    (err: { code?: string; fixHint?: string }) =>
      err.code === "CC1012" && typeof err.fixHint === "string" && err.fixHint.includes("libsvtav1"),
  );
});

test("x264 and x265 defaults emit content tune, aq-mode=3, 2s GOP, high profile, and hvc1 tag", () => {
  const x264Graphics = buildVideoEncoderArgs({ ...baseOpts, codec: "h264", content: "graphics" });
  assert.ok(x264Graphics.includes("-profile:v") && x264Graphics[x264Graphics.indexOf("-profile:v") + 1] === "high");
  assert.ok(x264Graphics.includes("-tune") && x264Graphics[x264Graphics.indexOf("-tune") + 1] === "animation");
  assert.ok(x264Graphics.includes("-x264-params") && x264Graphics[x264Graphics.indexOf("-x264-params") + 1] === "aq-mode=3");
  assert.ok(x264Graphics.includes("-g") && x264Graphics[x264Graphics.indexOf("-g") + 1] === "60");
  assert.ok(x264Graphics.includes("-keyint_min") && x264Graphics[x264Graphics.indexOf("-keyint_min") + 1] === "60");
  assert.ok(x264Graphics.includes("-movflags") && x264Graphics[x264Graphics.indexOf("-movflags") + 1] === "+faststart");

  const x264Footage = buildVideoEncoderArgs({ ...baseOpts, codec: "h264", content: "footage" });
  assert.ok(x264Footage.includes("-tune") && x264Footage[x264Footage.indexOf("-tune") + 1] === "film");

  const x265Graphics = buildVideoEncoderArgs({ ...baseOpts, codec: "h265", content: "graphics" });
  assert.ok(x265Graphics.includes("-tune") && x265Graphics[x265Graphics.indexOf("-tune") + 1] === "animation");
  assert.ok(x265Graphics.includes("-x265-params") && x265Graphics[x265Graphics.indexOf("-x265-params") + 1] === "aq-mode=3");
  assert.ok(x265Graphics.includes("-tag:v") && x265Graphics[x265Graphics.indexOf("-tag:v") + 1] === "hvc1");

  const x265Footage = buildVideoEncoderArgs({ ...baseOpts, codec: "h265", content: "footage" });
  assert.equal(x265Footage.includes("-tune"), false);
});

test("resolveRenderContent infers footage when a video clip exists, else graphics", () => {
  assert.equal(resolveRenderContent("graphics"), "graphics");
  assert.equal(resolveRenderContent("footage"), "footage");
  assert.equal(
    resolveRenderContent("auto", { rootTimeline: { tracks: [{ clips: [{ type: "shape" }] }] } }),
    "graphics",
  );
  assert.equal(
    resolveRenderContent("auto", { rootTimeline: { tracks: [{ clips: [{ type: "video" }] }] } }),
    "footage",
  );
});

test("integration: hardware encoder argument smoke check when available", (t) => {
  if (!requireEncoder("h264_nvenc")) {
    t.skip("h264_nvenc not available in environment");
    return;
  }
  const args = buildVideoEncoderArgs({ ...baseOpts, backend: "nvenc", codec: "h264" });
  assert.ok(args.includes("h264_nvenc"));
});
